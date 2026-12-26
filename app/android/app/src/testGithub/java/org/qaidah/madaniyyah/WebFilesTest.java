package org.qaidah.madaniyyah;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class WebFilesTest {

    private static final String[] INSTALLED = {
        "AndroidManifest.xml", "version 1.0.5",
        "classes.dex", "code",
        "META-INF/version-control-info.textproto", "commit a",
        "assets/public/index.html", "home 5",
        "assets/public/data/book.json", "book 5",
        "assets/public/audio/007.mp3", "sound",
    };

    @Rule
    public TemporaryFolder folder = new TemporaryFolder();

    private File installed;
    private WebFiles web;

    @Before
    public void start() throws IOException {
        installed = apk("installed.apk", INSTALLED);
        web = reopened("1.0.5", 1);
    }

    /** Names and contents in turn. Sounds are not compressed, as in a real APK. */
    private File apk(String name, String... files) throws IOException {
        File apk = new File(folder.getRoot(), name);
        try (ZipOutputStream zip = new ZipOutputStream(new FileOutputStream(apk))) {
            for (int i = 0; i < files.length; i += 2) {
                byte[] content = files[i + 1].getBytes(StandardCharsets.UTF_8);
                ZipEntry entry = new ZipEntry(files[i]);
                if (files[i].endsWith(".mp3")) {
                    CRC32 crc = new CRC32();
                    crc.update(content);
                    entry.setMethod(ZipEntry.STORED);
                    entry.setSize(content.length);
                    entry.setCrc(crc.getValue());
                }
                zip.putNextEntry(entry);
                zip.write(content);
            }
        }
        return apk;
    }

    /** The installed app, with some files replaced or added. */
    private File version(String version, String... changes) throws IOException {
        String[] files = INSTALLED.clone();
        files[1] = "version " + version;
        files[5] = "commit of " + version;
        String[] all = java.util.Arrays.copyOf(files, files.length + changes.length);
        int length = files.length;
        for (int i = 0; i < changes.length; i += 2) {
            int at = java.util.Arrays.asList(files).indexOf(changes[i]);
            if (at < 0) at = (length += 2) - 2;
            all[at] = changes[i];
            all[at + 1] = changes[i + 1];
        }
        return apk(version + ".apk", java.util.Arrays.copyOf(all, length));
    }

    private void add(String version) throws IOException {
        web.add(version, installed, version(version, "assets/public/index.html", "home " + version, "assets/public/assets/new.js", "script " + version));
    }

    private WebFiles reopened(String version, long installedAt) {
        return new WebFiles(new File(folder.getRoot(), "web"), version, installedAt);
    }

    /** What happens when the app starts; confirmed: its pages opened. */
    private String launch(boolean confirmed) throws IOException {
        web = reopened("1.0.5", 1);
        String broken = web.open();
        if (confirmed) web.started();
        return broken;
    }

    private String read(String path) throws IOException {
        File file = web.find(path);
        return file == null ? null : new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
    }

    @Test
    public void onlyWebFilesCanChangeWithoutInstalling() throws IOException {
        assertTrue(WebFiles.sameApp(installed, version("1.0.6", "assets/public/index.html", "home 6")));
        assertFalse(WebFiles.sameApp(installed, version("1.0.6", "classes.dex", "other code")));
        assertFalse(WebFiles.sameApp(installed, version("1.0.6", "lib/arm64-v8a/new.so", "library")));
        assertFalse(WebFiles.sameApp(installed, version("1.0.6", "assets/capacitor.config.json", "{}")));
        assertFalse("something removed", WebFiles.sameApp(version("1.0.6", "res/icon.png", "icon"), installed));
    }

    @Test
    public void keepsOnlyWhatDiffers() throws IOException {
        web.add("1.0.6", installed, version("1.0.6", "assets/public/index.html", "home 6", "assets/public/audio/007.mp3", "better sound"));
        assertTrue(web.has("1.0.6"));
        assertNull("nothing changes under the reader's eyes", web.find("/index.html"));
        assertEquals("1.0.5", web.version());

        launch(true);
        assertEquals("1.0.6", web.version());
        assertEquals("home 6", read("/index.html"));
        assertEquals("home 6", read("/"));
        assertEquals("better sound", read("/audio/007.mp3"));
        assertNull("the app has it already", web.find("/data/book.json"));
    }

    @Test
    public void neverLeavesItsFolder() throws IOException {
        add("1.0.6");
        launch(true);
        Files.write(new File(folder.getRoot(), "secret").toPath(), new byte[] { 1 });
        for (String path : new String[] { "/../started", "/../../../../secret", "/assets/../../started", "/assets", "", null }) assertNull(path, web.find(path));
    }

    @Test
    public void theNewestVersionWinsAndOlderOnesAreDeletedOnceItWorks() throws IOException {
        add("1.0.9");
        add("1.0.10");
        launch(false);
        assertEquals("1.0.10", web.version());
        assertTrue(web.has("1.0.9"));
        web.started();
        assertFalse(web.has("1.0.9"));
        assertEquals("script 1.0.10", read("/assets/new.js"));
    }

    @Test
    public void aVersionThatNeverStartsIsDroppedForThePreviousOne() throws IOException {
        add("1.0.6");
        launch(true);
        add("1.0.7");
        for (int i = 0; i < 3; i++) {
            assertNull(launch(false));
            assertEquals("1.0.7", web.version());
        }
        assertEquals("1.0.7", launch(false));
        assertEquals("1.0.6", web.version());
        assertEquals("home 1.0.6", read("/index.html"));
        assertTrue("not offered again", web.refused("1.0.7"));
        assertFalse(web.has("1.0.7"));
        assertNull("reported once", launch(true));

        add("1.0.8");
        launch(true);
        assertEquals("1.0.8", web.version());
    }

    @Test
    public void aVersionThatStartedOnceIsKept() throws IOException {
        add("1.0.6");
        launch(true);
        for (int i = 0; i < 5; i++) assertNull(launch(false));
        assertEquals("1.0.6", web.version());
    }

    @Test
    public void onlyANewerVersionIsNew() throws IOException {
        add("1.0.10");
        assertTrue(web.isNewer("1.0.10"));
        launch(true);
        assertTrue(web.isNewer("1.0.11"));
        assertFalse(web.isNewer("1.0.10"));
        assertFalse("an older version signed with the same key", web.isNewer("1.0.9"));
    }

    @Test
    public void aFailedCopyLeavesNothingBehind() throws IOException {
        File strange = version("1.0.6", "assets/public/a.js", "fine", "assets/public/../../../../out.js", "outside");
        assertThrows(IOException.class, () -> web.add("1.0.6", installed, strange));
        assertFalse(web.has("1.0.6"));
        assertArrayEquals(new String[0], new File(folder.getRoot(), "web").listFiles()[0].list());
        assertFalse(new File(folder.getRoot(), "out.js").exists());
    }

    @Test
    public void installingTheAppAgainStartsAfresh() throws IOException {
        add("1.0.6");
        web = reopened("1.0.6", 2);
        web.open();
        assertEquals("1.0.6", web.version());
        assertNull("the files were made for the app before", web.find("/index.html"));
        assertArrayEquals(new String[0], new File(folder.getRoot(), "web").list());
    }

    @Test
    public void anInterruptedCopyIsNotUsed() throws IOException {
        add("1.0.6");
        File base = new File(folder.getRoot(), "web").listFiles()[0];
        assertTrue(new File(base, "1.0.6").renameTo(new File(base, "1.0.7.part")));
        launch(true);
        assertEquals("1.0.5", web.version());
        assertFalse(web.has("1.0.7"));
        add("1.0.7");
        launch(true);
        assertNotNull(web.find("/index.html"));
    }
}
