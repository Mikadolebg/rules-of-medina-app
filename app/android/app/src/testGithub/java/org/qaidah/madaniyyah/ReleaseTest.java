package org.qaidah.madaniyyah;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeFalse;

import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.CRC32;
import java.util.zip.CheckedInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/**
 * Before publishing, updates the APK that people have now to the new one, with the code of the updater.
 * scripts/checkupdate.mjs gives the two APKs; without them this test is skipped.
 */
public class ReleaseTest {

    private static final Pattern MANIFEST = Pattern.compile("\"size\": (\\d+),\\s*\"sha256\": \"([0-9a-f]{64})\"");

    @Rule
    public TemporaryFolder folder = new TemporaryFolder();

    @Test
    public void thePublishedAppBecomesTheNewOne() throws Exception {
        String published = System.getProperty("qaidah.published", "");
        assumeFalse(published.isEmpty());
        File release = new File(System.getProperty("qaidah.release", ""));
        byte[] apk = Files.readAllBytes(new File(release, "qaidah-madaniyyah.apk").toPath());
        Matcher manifest = MANIFEST.matcher(new String(Files.readAllBytes(new File(release, "latest.json").toPath())));
        assertTrue("latest.json has a size and a hash", manifest.find());
        assertEquals(apk.length, Long.parseLong(manifest.group(1)));

        Recipe recipe = recipe(release, published, apk.length);
        File target = new File(folder.getRoot(), "new.apk");
        try (TinyServer server = new TinyServer(apk)) {
            Download.file(server.url("/apk"), target, manifest.group(2), recipe, (done, total) -> {});
        }
        assertArrayEquals(apk, Files.readAllBytes(target.toPath()));
        assertEquals("signed with the same key, or phones refuse it", signers(new File(published)), signers(target));

        assertEquals("true".equals(System.getProperty("qaidah.install", "")), !WebFiles.sameApp(new File(published), target));
        checkWebFiles(new File(published), target);

        // the script counted what changed in its own way: here too, only that is downloaded
        int usualGap = Recipe.smallGap;
        Recipe.smallGap = 0;
        try {
            assertEquals(Long.parseLong(System.getProperty("qaidah.bytes", "")), recipe(release, published, apk.length).toDownload());
        } finally {
            Recipe.smallGap = usualGap;
        }
    }

    /** The files kept by the app, with those it already has, are the pages of the new version. */
    private void checkWebFiles(File published, File target) throws IOException {
        WebFiles web = new WebFiles(folder.newFolder("web"), "0.0.1", 0);
        web.add("0.0.2", published, target);
        web.open();
        assertEquals("0.0.2", web.version());
        try (ZipFile before = new ZipFile(published); ZipFile after = new ZipFile(target)) {
            for (ZipEntry entry : Collections.list(after.entries())) {
                if (!entry.getName().startsWith("assets/public/")) continue;
                File changed = web.find(entry.getName().substring("assets/public".length()));
                InputStream shown = changed != null ? new FileInputStream(changed) : before.getInputStream(before.getEntry(entry.getName()));
                try (InputStream in = new CheckedInputStream(shown, new CRC32())) {
                    byte[] buffer = new byte[64 * 1024];
                    while (in.read(buffer) != -1) continue;
                    assertEquals(entry.getName(), entry.getCrc(), ((CheckedInputStream) in).getChecksum().getValue());
                }
            }
        }
    }

    private static Recipe recipe(File release, String published, long size) throws IOException {
        try (InputStream pieces = new FileInputStream(new File(release, "qaidah-madaniyyah.apk.pieces"))) {
            return Recipe.light(pieces, new File(published), size);
        }
    }

    private static List<X509Certificate> signers(File apk) throws Exception {
        ApkVerifier.Result result = new ApkVerifier.Builder(apk).build().verify();
        assertTrue("valid signature", result.isVerified());
        return result.getSignerCertificates();
    }
}
