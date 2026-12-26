package org.qaidah.madaniyyah;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Versions that Android does not have to install. When only the pages, sounds, texts and buttons change, the app
 * keeps the files that differ and opens them instead of its own: nothing to confirm, no security scan.
 *
 * <pre>
 * folder/installed app/version/files/    what differs from the installed app
 *                             /tries     one byte for each start, until one works
 *                             /started   it works
 *                             /refused   it never started: its files are gone, and it is not offered again
 * </pre>
 */
final class WebFiles {

    private static final String WEB = "assets/public/";
    private static final String FILES = "files";
    private static final String TRIES = "tries";
    private static final String STARTED = "started";
    private static final String REFUSED = "refused";
    private static final String PART = ".part";
    private static final Pattern VERSION = Pattern.compile("\\d{1,3}\\.\\d{1,2}\\.\\d{1,2}");
    /** the user may close the app before its pages open, so one failure proves nothing */
    private static final int MAX_TRIES = 3;
    private static final int BUFFER = 64 * 1024;

    private final File root;
    /** the files are only right next to the app they were compared with */
    private final File folder;
    private final String installed;
    /** version on screen; null when it is the installed one */
    private volatile File active;

    WebFiles(File root, String installed, long installedAt) {
        this.root = root;
        this.folder = new File(root, installed + "-" + installedAt);
        this.installed = installed;
    }

    /**
     * True if both APKs hold the same Android app. The manifest contains the version, so it always differs:
     * build.gradle copies its other changes into the resources, which are compared here.
     */
    static boolean sameApp(File installed, File apk) throws IOException {
        return checksums(installed, false).equals(checksums(apk, false));
    }

    private static Map<String, Long> checksums(File apk, boolean web) throws IOException {
        Map<String, Long> found = new HashMap<>();
        try (ZipFile zip = new ZipFile(apk)) {
            for (ZipEntry entry : Collections.list(zip.entries())) {
                String name = entry.getName();
                if (name.startsWith(WEB) != web) continue;
                if (name.startsWith("META-INF/") || name.equals("AndroidManifest.xml")) continue;
                found.put(name, entry.getCrc());
            }
        }
        return found;
    }

    /** Keeps what this version changes. It shows at the next start, never in the middle of a page. */
    synchronized void add(String version, File installedApk, File apk) throws IOException {
        File part = new File(folder, version + PART);
        delete(part);
        try {
            extract(installedApk, apk, new File(part, FILES));
            File target = new File(folder, version);
            delete(target);
            if (!part.renameTo(target)) throw new IOException("Version not saved");
        } finally {
            delete(part); // on a full phone, what was copied would stay in the way
        }
    }

    private static void extract(File installedApk, File apk, File files) throws IOException {
        Map<String, Long> known = checksums(installedApk, true);
        try (ZipFile zip = new ZipFile(apk)) {
            for (ZipEntry entry : Collections.list(zip.entries())) {
                String name = entry.getName();
                if (!name.startsWith(WEB) || entry.isDirectory()) continue;
                if (Long.valueOf(entry.getCrc()).equals(known.get(name))) continue;
                if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException("Stopped");
                File target = new File(files, name.substring(WEB.length()));
                if (!inside(files, target)) throw new IOException("Unexpected file name: " + name);
                copy(zip.getInputStream(entry), target);
            }
        }
    }

    private static void copy(InputStream from, File target) throws IOException {
        File parent = target.getParentFile();
        if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Folder not created: " + parent);
        try (InputStream in = from; FileOutputStream out = new FileOutputStream(target)) {
            byte[] buffer = new byte[BUFFER];
            for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
            out.getFD().sync(); // the APK is deleted next: after a power cut, nothing else would hold this file
        }
    }

    /** Chooses the newest version that works. Returns the one given up just now, if any. */
    synchronized String open() {
        for (File other : list(root)) if (!other.equals(folder)) delete(other);
        String broken = null;
        File chosen = null;
        File[] versions = list(folder);
        Arrays.sort(versions, (a, b) -> compare(b.getName(), a.getName()));
        for (File version : versions) {
            if (!VERSION.matcher(version.getName()).matches()) delete(version);
            else if (chosen == null && !refused(version.getName())) {
                if (mayStart(version)) chosen = version;
                else broken = version.getName();
            }
        }
        active = chosen;
        return broken;
    }

    private static boolean mayStart(File version) {
        if (new File(version, STARTED).exists()) return true;
        File tries = new File(version, TRIES);
        try {
            if (tries.length() < MAX_TRIES) {
                try (OutputStream out = new FileOutputStream(tries, true)) {
                    out.write(1);
                }
                return true;
            }
            mark(version, REFUSED);
            delete(new File(version, FILES));
        } catch (IOException e) {
            // nothing can be written: without a count of the tries, better stay on the version that works
        }
        return false;
    }

    /** The pages opened: this version is good, and the ones before it are no longer needed. */
    synchronized void started() throws IOException {
        File version = active;
        if (version == null) return;
        mark(version, STARTED);
        for (File other : list(folder)) if (compare(other.getName(), version.getName()) < 0) delete(other);
    }

    private static void mark(File version, String name) throws IOException {
        new FileOutputStream(new File(version, name)).close();
    }

    String version() {
        File version = active;
        return version == null ? installed : version.getName();
    }

    boolean isNewer(String version) {
        return compare(version, version()) > 0;
    }

    boolean has(String version) {
        return new File(folder, version).isDirectory() && !refused(version);
    }

    boolean refused(String version) {
        return new File(new File(folder, version), REFUSED).exists();
    }

    /** The changed file at this address of the app, or null if the installed app has the right one. */
    File find(String path) {
        File version = active;
        if (version == null || path == null) return null;
        File files = new File(version, FILES);
        File file = new File(files, path.equals("/") ? "index.html" : path);
        try {
            return file.isFile() && inside(files, file) ? file : null;
        } catch (IOException e) {
            return null;
        }
    }

    private static boolean inside(File folder, File file) throws IOException {
        return file.getCanonicalPath().startsWith(folder.getCanonicalPath() + File.separator);
    }

    /** 1.0.10 comes after 1.0.9. Anything that is not a version comes first. */
    private static int compare(String a, String b) {
        boolean known = VERSION.matcher(a).matches();
        if (known != VERSION.matcher(b).matches()) return known ? 1 : -1;
        if (!known) return a.compareTo(b);
        List<String> left = Arrays.asList(a.split("\\."));
        List<String> right = Arrays.asList(b.split("\\."));
        for (int i = 0; i < left.size(); i++) {
            int order = Integer.compare(Integer.parseInt(left.get(i)), Integer.parseInt(right.get(i)));
            if (order != 0) return order;
        }
        return 0;
    }

    private static File[] list(File folder) {
        File[] files = folder.listFiles();
        return files == null ? new File[0] : files;
    }

    private static void delete(File file) {
        for (File child : list(file)) delete(child);
        file.delete(); // what stays is tried again at the next start
    }
}
