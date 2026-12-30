package com.bradleyanalytics.app;

import android.app.PictureInPictureParams;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean small = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BAExtras.class);
        super.onCreate(savedInstanceState);
    }

    // leaving the app while a video plays: the app shrinks to a small window that shows only the video
    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (!BAExtras.playing || Build.VERSION.SDK_INT < 26 || !getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;
        try {
            enterPictureInPictureMode(new PictureInPictureParams.Builder().setAspectRatio(BAExtras.tall ? new Rational(9, 16) : new Rational(16, 9)).build());
        } catch (Exception e) { /* (turned off for this app in the phone's settings) */ }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean on, Configuration c) {
        super.onPictureInPictureModeChanged(on, c);
        small = on;
        BAExtras.pip(on);
    }

    // the small window closed: the video stops with it
    @Override
    public void onStop() {
        super.onStop();
        if (BAExtras.playing && !small && bridge != null) bridge.getWebView().onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (bridge != null) bridge.getWebView().onResume();
    }
}
