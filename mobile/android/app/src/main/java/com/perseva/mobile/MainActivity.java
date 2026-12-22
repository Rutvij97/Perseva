// Copyright (c) 2026 the Perseva authors.
package com.perseva.mobile;

import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PersevaShellPlugin.class);
        super.onCreate(savedInstanceState);
        Downloads.attach(this, bridge.getWebView());
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    // The page goes back a step itself: the server's page closes what is open or returns to the bot
                    // list, and the connect screen returns from its form. Going back in the web view's history would
                    // land on the connect screen and load the server again. Any other page is not asked, so it
                    // cannot hold the button; with nothing to go back from, the app steps aside.
                    WebView page = bridge.getWebView();
                    if (!PersevaShellPlugin.asksPage(MainActivity.this, page.getUrl(), bridge.getLocalUrl())) {
                        moveTaskToBack(true);
                        return;
                    }
                    page.evaluateJavascript(
                        "(function(){try{return window.__persevaBack?window.__persevaBack()===true:false}catch(e){return false}})()",
                        handled -> { if (!"true".equals(handled)) moveTaskToBack(true); }
                    );
                }
            }
        );
    }
}
