package org.qaidah.madaniyyah;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.IntentCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.regex.Pattern;

/**
 * Updates from the versions published on GitHub. The address is fixed, and a file that is not signed with the key of
 * the installed app is refused: by this class when it only takes the web files, by Android when it installs.
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    private static final String RELEASES = "https://github.com/Mikadolebg/rules-of-medina-app/releases";
    private static final String MANIFEST = RELEASES + "/latest/download/latest.json";
    private static final String APK = "qaidah-madaniyyah.apk";
    private static final String PIECES = APK + ".pieces";
    /** see scripts/problems.mjs */
    private static final String REBUILD_PROBLEM = "problem-rebuild.txt";
    private static final String INSTALL_PROBLEM = "problem-install.txt";
    private static final String RESULT = "org.qaidah.madaniyyah.INSTALL_RESULT";
    private static final Pattern VERSION = Pattern.compile("\\d{1,3}\\.\\d{1,2}\\.\\d{1,2}");
    private static final Pattern SHA256 = Pattern.compile("[0-9a-f]{64}");
    private static final int COPY_BUFFER = 256 * 1024;
    private static final int MAX_MANIFEST = 16 * 1024;
    private static final int MAX_PIECES = 4 * 1024 * 1024;
    /** the settings are open: if this file is still there at the next start, Android closed the app meanwhile */
    private static final String ASKED = ".apk.asked";
    /** back in the app without an answer from Android for this long: the user may try again */
    private static final int PATIENCE_MS = 90_000;
    /** far above a real one: a wrong description cannot fill the phone */
    private static final long MAX_APK = 500L * 1024 * 1024;

    private final ExecutorService checks = Executors.newSingleThreadExecutor();
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    /** how to build each version; reading the installed app again would take a few seconds */
    private final Map<String, Recipe> recipes = new HashMap<>();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable unanswered = this::stopWaiting;
    private WebFiles web;
    /** version given up at this start, counted once the app may talk to GitHub */
    private volatile String broken;
    /** otherwise every version is installed */
    private boolean webAllowed;
    /** install request that is not over yet */
    private volatile PluginCall installing;
    private volatile int session = -1;
    /** this attempt asked Android not to show its window, and Android has not shown it */
    private volatile boolean silent;
    private volatile String sessionVersion = "";
    /** confirmation requested by Android; it waits if the app is no longer on screen */
    private Intent confirmation;
    private boolean visible;

    private final BroadcastReceiver results = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            onInstallResult(intent);
        }
    };

    @Override
    public void load() {
        ContextCompat.registerReceiver(getContext(), results, new IntentFilter(RESULT), ContextCompat.RECEIVER_NOT_EXPORTED);
        PackageInfo installed = installedApp(0);
        // once installed, the downloaded version is no longer needed
        deleteFiles(installed.versionName, true);
        web = new WebFiles(new File(getContext().getNoBackupFilesDir(), "web"), installed.versionName, installed.lastUpdateTime);
        // on older web views, Capacitor has to change the home page before showing it
        webAllowed = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        if (!webAllowed) return;
        openWeb();
        getBridge().setWebViewClient(new WebClient(getBridge(), web));
    }

    private void openWeb() {
        String dropped = web.open();
        if (dropped == null) return;
        Logger.error("Version " + dropped + " never started: back to " + web.version());
        broken = dropped;
    }

    private PackageInfo installedApp(int details) {
        try {
            return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), details);
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e); // our own package always exists
        }
    }

    private File installedApk() {
        return new File(getContext().getApplicationInfo().sourceDir);
    }

    @Override
    protected void handleOnResume() {
        visible = true;
        askConfirmation();
        if (installing != null) waitForAnswer();
    }

    @Override
    protected void handleOnPause() {
        visible = false;
        main.removeCallbacks(unanswered);
    }

    @Override
    protected void handleOnDestroy() {
        getContext().unregisterReceiver(results);
        main.removeCallbacks(unanswered);
        checks.shutdownNow();
        downloads.shutdownNow();
    }

    /** ok: the first page is on screen. Answers with the version in use, which may be newer than the installed one. */
    @PluginMethod
    public void started(PluginCall call) {
        boolean ok = call.getBoolean("ok", false);
        checks.execute(() -> {
            try {
                if (ok) web.started();
            } catch (IOException e) {
                Logger.warn("Start not recorded: " + e);
            }
            call.resolve(new JSObject().put("version", web.version()));
        });
    }

    /** Latest published version, as is: the web side reads and compares it. */
    @PluginMethod
    public void latest(PluginCall call) {
        checks.execute(() -> {
            try {
                String dropped = broken;
                broken = null;
                if (dropped != null) count(dropped, INSTALL_PROBLEM);
                JSObject answer = new JSObject();
                answer.put("manifest", new String(Download.small(MANIFEST, MAX_MANIFEST), StandardCharsets.UTF_8));
                call.resolve(answer);
            } catch (Exception e) {
                call.reject("Version not read", e);
            }
        });
    }

    /**
     * Tells whether this version is already here, or how much there is to download; other files are deleted.
     * web: it opens without an install. refused: it never started, so it must not be offered again.
     * resume: the user has just allowed installs, and Android closed the app at that moment (Android 11 does).
     */
    @PluginMethod
    public void prepared(PluginCall call) {
        String version = call.getString("version", "");
        long size = call.getData().optLong("size");
        if (!VERSION.matcher(version).matches() || size <= 0 || size > MAX_APK) {
            call.reject("Unreadable version");
            return;
        }
        checks.execute(() -> {
            try {
                deleteFiles(version, false);
                takeWebFiles(version);
                JSObject answer = new JSObject();
                boolean refused = web.refused(version);
                boolean ready = opens(version) || apk(version).exists();
                answer.put("ready", ready);
                answer.put("web", opens(version));
                answer.put("refused", refused);
                File asked = new File(folder(), version + ASKED);
                answer.put("resume", asked.exists() && allowed());
                if (asked.exists() && !asked.delete()) Logger.warn("Not deleted: " + asked);
                if (!ready && !refused) answer.put("download", recipe(version, size).toDownload());
                call.resolve(answer);
            } catch (Exception e) {
                call.reject("Version not prepared", e);
            }
        });
    }

    /** Deletes the files of this version, or those of all the others. */
    private void deleteFiles(String version, boolean own) {
        File[] files = folder().listFiles();
        if (files == null) return;
        for (File file : files) {
            if (file.getName().startsWith(version + ".apk") == own && !file.delete()) Logger.warn("Not deleted: " + file);
        }
    }

    /** Uses what the installed app already has; if that is not possible, everything is downloaded. */
    private Recipe recipe(String version, long size) {
        synchronized (recipes) {
            Recipe known = recipes.get(version);
            if (known != null) return known;
            Recipe recipe = Recipe.whole(size);
            File pieces = pieces(version);
            try {
                if (!pieces.exists()) save(Download.small(address(version) + PIECES, MAX_PIECES), pieces);
            } catch (FileNotFoundException e) {
                Logger.info("No list of pieces for this version");
            } catch (IOException e) {
                Logger.warn("List of pieces not received: " + e);
                return recipe; // worth another try later
            }
            if (pieces.length() > 0) {
                try (InputStream in = new FileInputStream(pieces)) {
                    recipe = Recipe.light(in, installedApk(), size);
                } catch (IOException | RuntimeException e) {
                    return giveUp(version, size, e);
                }
            }
            recipes.put(version, recipe);
            return recipe;
        }
    }

    /** The light update does not work. The list is emptied: after a restart too, the whole download goes on. */
    private Recipe giveUp(String version, long size, Exception problem) {
        Logger.warn("Light update not possible, everything will be downloaded: " + problem);
        Recipe whole = Recipe.whole(size);
        synchronized (recipes) {
            recipes.put(version, whole);
            try {
                save(new byte[0], pieces(version));
            } catch (IOException e) {
                Logger.warn("List of pieces not emptied: " + e);
            }
        }
        count(version, REBUILD_PROBLEM);
        return whole;
    }

    /**
     * Downloads a tiny file of the release, once per version. GitHub counts its downloads, which shows how many phones
     * have a problem; nothing about the phone or the user is sent.
     */
    private void count(String version, String problem) {
        File counted = new File(folder(), version + ".apk." + problem);
        try {
            checks.execute(() -> {
                try {
                    if (counted.createNewFile()) Download.small(address(version) + problem, MAX_MANIFEST);
                } catch (IOException e) {
                    Logger.info("Problem not counted: " + e);
                    counted.delete();
                }
            });
        } catch (RejectedExecutionException e) {
            Logger.info("Problem not counted: the app is closing");
        }
    }

    private static void save(byte[] content, File target) throws IOException {
        File part = new File(target.getPath() + ".part");
        try (OutputStream out = new FileOutputStream(part)) {
            out.write(content);
        }
        if (!part.renameTo(target)) throw new IOException("File not saved");
    }

    /** Answers with web: true if this version opens without an install. */
    @PluginMethod
    public void download(PluginCall call) {
        String version = call.getString("version", "");
        String sha256 = call.getString("sha256", "");
        long size = call.getData().optLong("size");
        long announced = call.getData().optLong("download", size);
        if (!VERSION.matcher(version).matches() || !SHA256.matcher(sha256).matches() || size <= 0 || size > MAX_APK) {
            call.reject("Unreadable version");
            return;
        }
        downloads.execute(() -> {
            // two downloads never write the same file, even if the app was reopened
            synchronized (Download.class) {
                try {
                    if (!opens(version) && !apk(version).exists()) fetch(version, size, sha256, announced);
                    takeWebFiles(version);
                    call.resolve(new JSObject().put("web", opens(version)));
                } catch (Exception e) {
                    call.reject("Download failed", e);
                }
            }
        });
    }

    /** agreed: the size the user saw. If it takes more after all, nothing is downloaded: the button shows the new size. */
    private void fetch(String version, long size, String sha256, long agreed) throws IOException {
        Recipe recipe = recipe(version, size);
        if (recipe.toDownload() > agreed) throw new IOException("More to download than what the user agreed to");
        try {
            Download.file(address(version) + APK, apk(version), sha256, recipe, progress());
        } catch (Download.WrongFile | RuntimeException e) {
            if (!recipe.isWhole()) giveUp(version, size, e);
            throw e;
        }
    }

    /** This version is here and needs no install. */
    private boolean opens(String version) {
        return webAllowed && web.has(version);
    }

    /** If the downloaded APK only changes web files, they are kept and the APK is deleted: nothing to install. */
    private void takeWebFiles(String version) throws IOException {
        if (!apk(version).exists()) return;
        synchronized (Download.class) {
            File apk = apk(version);
            if (!apk.exists()) return;
            if (web.refused(version)) {
                deleteFiles(version, true);
                return;
            }
            if (!web.isNewer(version) || !signedLikeThisApp(apk, version)) {
                deleteFiles(version, true);
                count(version, INSTALL_PROBLEM);
                throw new IOException("Not a new version signed with the key of this app");
            }
            if (!webAllowed) return;
            try {
                if (!WebFiles.sameApp(installedApk(), apk)) return;
                web.add(version, installedApk(), apk);
            } catch (IOException e) {
                Logger.error("Files not kept, so Android will install this version", e);
                return;
            }
            deleteFiles(version, true);
        }
    }

    /** The check Android does before an install. */
    @SuppressWarnings("deprecation") // the newer flag reads nothing from a file on Android 9
    private boolean signedLikeThisApp(File apk, String version) {
        int details = PackageManager.GET_SIGNATURES;
        PackageInfo file = getContext().getPackageManager().getPackageArchiveInfo(apk.getPath(), details);
        if (file == null || file.signatures == null || file.signatures.length == 0) return false;
        PackageInfo installed = installedApp(details);
        return installed.packageName.equals(file.packageName) && version.equals(file.versionName) && Arrays.equals(installed.signatures, file.signatures);
    }

    private Download.Progress progress() {
        long[] last = { -1 };
        return (done, total) -> {
            long percent = (100 * done) / total;
            if (percent == last[0]) return;
            last[0] = percent;
            JSObject event = new JSObject();
            event.put("percent", percent);
            notifyListeners("progress", event);
        };
    }

    /** Opens a version that needs no install. */
    @PluginMethod
    public void restart(PluginCall call) {
        call.resolve();
        openWeb();
        getBridge().reload();
    }

    /**
     * ask: opens the settings if installs are not allowed yet, once the user knows why.
     * Answers when it ended without an install: the user declined, or did not answer. A success closes the app.
     */
    @PluginMethod
    public void install(PluginCall call) {
        String version = call.getString("version", "");
        if (!VERSION.matcher(version).matches() || !apk(version).exists()) {
            call.reject("Version not downloaded");
            return;
        }
        if (allowed()) {
            commit(call, true);
            return;
        }
        if (!call.getBoolean("ask", false)) {
            call.reject("Install not allowed yet", "NOT_ALLOWED");
            return;
        }
        try {
            save(new byte[0], new File(folder(), version + ASKED));
            Uri app = Uri.parse("package:" + getContext().getPackageName());
            startActivityForResult(call, new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app), "onPermission");
        } catch (IOException | RuntimeException e) {
            call.reject("Setting not found", "NOT_ALLOWED", e);
        }
    }

    @ActivityCallback
    private void onPermission(PluginCall call, ActivityResult result) {
        // Android had closed the app: the pages started again and go on by themselves (see "resume")
        if (call == null || PluginCall.CALLBACK_ID_DANGLING.equals(call.getCallbackId())) return;
        File asked = new File(folder(), call.getString("version", "") + ASKED);
        if (!asked.delete()) Logger.warn("Not deleted: " + asked);
        if (allowed()) commit(call, true);
        else call.reject("Install not allowed", "NOT_ALLOWED");
    }

    private boolean allowed() {
        // before Android 8, the system installer asks for permission itself
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    /** silently: Android may skip its window, since the user has just agreed in the app. */
    private void commit(PluginCall call, boolean silently) {
        String version = call.getString("version", "");
        File apk = apk(version);
        installing = call;
        sessionVersion = version;
        silent = silently && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;
        downloads.execute(() -> {
            try {
                send(apk);
                main.post(() -> {
                    if (visible && installing != null) waitForAnswer();
                });
            } catch (Exception e) {
                installing = null;
                // some phones refuse here already; an IOException is more likely a full phone
                if (e instanceof RuntimeException) count(version, INSTALL_PROBLEM);
                call.reject("Install failed", e);
            }
        });
    }

    private void send(File apk) throws IOException {
        PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
        session = -1; // the answers of abandoned sessions are ignored
        for (PackageInstaller.SessionInfo old : installer.getMySessions()) installer.abandonSession(old.getSessionId());
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(getContext().getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(silent ? PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED : PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
        }
        int id = installer.createSession(params);
        session = id;
        try {
            fill(installer, id, apk);
        } catch (IOException | RuntimeException e) {
            installer.abandonSession(id); // otherwise Android keeps the space reserved
            throw e;
        }
    }

    private void fill(PackageInstaller installer, int id, File apk) throws IOException {
        try (PackageInstaller.Session content = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = content.openWrite(APK, 0, apk.length())) {
                byte[] buffer = new byte[COPY_BUFFER];
                for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
                content.fsync(out);
            }
            // Android adds the result to this Intent, so it must be mutable; only we receive it
            int mutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0;
            Intent result = new Intent(RESULT).setPackage(getContext().getPackageName());
            content.commit(PendingIntent.getBroadcast(getContext(), id, result, PendingIntent.FLAG_UPDATE_CURRENT | mutable).getIntentSender());
        }
    }

    private void onInstallResult(Intent intent) {
        // answer to an earlier attempt, abandoned since
        if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != session) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            silent = false;
            confirmation = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent.class);
            askConfirmation();
            return;
        }
        PluginCall call = installing;
        installing = null;
        main.removeCallbacks(unanswered);
        if (silent && call != null && status != PackageInstaller.STATUS_SUCCESS && status != PackageInstaller.STATUS_FAILURE_STORAGE) {
            // Xiaomi refuses silent updates, as if the user had declined: nobody was asked, so ask now
            Logger.info("Silent install refused (" + status + "): asking the user");
            commit(call, false);
            return;
        }
        if (status == PackageInstaller.STATUS_SUCCESS || status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            if (call != null) call.resolve(); // done, or declined by the user: nothing to report
            return;
        }
        String reason = "Install refused (" + status + "): " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        Logger.error(reason);
        // a full phone is not a fault of the update
        if (status != PackageInstaller.STATUS_FAILURE_STORAGE) count(sessionVersion, INSTALL_PROBLEM);
        if (call != null) call.reject(reason);
    }

    /** Someone who leaves Android's window without choosing sends no answer. */
    private void waitForAnswer() {
        main.removeCallbacks(unanswered);
        main.postDelayed(unanswered, PATIENCE_MS);
    }

    private void stopWaiting() {
        PackageInstaller.SessionInfo info = getContext().getPackageManager().getPackageInstaller().getSessionInfo(session);
        if (info != null && info.isActive()) {
            waitForAnswer(); // a slow phone is still installing
            return;
        }
        PluginCall call = installing;
        installing = null;
        if (call != null) call.resolve();
    }

    private void askConfirmation() {
        if (!visible || confirmation == null) return;
        Intent asked = confirmation;
        confirmation = null;
        getActivity().startActivity(asked);
    }

    private static String address(String version) {
        return RELEASES + "/download/v" + version + "/";
    }

    private File apk(String version) {
        return new File(folder(), version + ".apk");
    }

    private File pieces(String version) {
        return new File(folder(), version + ".apk.pieces");
    }

    private File folder() {
        File folder = new File(getContext().getNoBackupFilesDir(), "updates");
        if (!folder.isDirectory() && !folder.mkdirs()) Logger.warn("Update folder not created");
        return folder;
    }
}
