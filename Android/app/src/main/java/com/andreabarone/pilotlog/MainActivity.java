package com.andreabarone.pilotlog;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(LocalProtection.class);
        super.onCreate(state);
    }
}
