package org.qaidah.madaniyyah;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.Logger;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.net.URLConnection;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/** Opens the files of a version that did not need installing. Capacitor opens all the others from the app. */
final class WebClient extends BridgeWebViewClient {

    private static final Map<String, String> TEXTS = new HashMap<>();

    static {
        TEXTS.put("html", "text/html");
        TEXTS.put("css", "text/css");
        TEXTS.put("js", "application/javascript");
        TEXTS.put("json", "application/json");
        TEXTS.put("webmanifest", "application/manifest+json");
        TEXTS.put("svg", "image/svg+xml");
    }

    private final Bridge app;
    private final WebFiles files;

    WebClient(Bridge app, WebFiles files) {
        super(app);
        this.app = app;
        this.files = files;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        File file = app.getLocalUrl().equals(url.getScheme() + "://" + url.getAuthority()) ? files.find(url.getPath()) : null;
        if (file != null) {
            try {
                return answer(file);
            } catch (FileNotFoundException e) {
                Logger.error("Changed file not opened: " + file, e);
            }
        }
        return super.shouldInterceptRequest(view, request);
    }

    private static WebResourceResponse answer(File file) throws FileNotFoundException {
        String name = file.getName();
        String text = TEXTS.get(name.substring(name.lastIndexOf('.') + 1));
        String type = text != null ? text : name.endsWith(".webp") ? "image/webp" : URLConnection.guessContentTypeFromName(name);
        Map<String, String> headers = Collections.singletonMap("Cache-Control", "no-cache");
        return new WebResourceResponse(type, text != null ? "utf-8" : null, 200, "OK", headers, new FileInputStream(file));
    }
}
