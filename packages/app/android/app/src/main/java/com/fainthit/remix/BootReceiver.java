package com.fainthit.remix;

import android.app.admin.DevicePolicyManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        DevicePolicyManager manager = context.getSystemService(DevicePolicyManager.class);
        if (manager != null && manager.isDeviceOwnerApp(context.getPackageName())
            && context.getSharedPreferences("remix-operator-settings", Context.MODE_PRIVATE)
                .getBoolean("boot", false)) {
            context.startActivity(new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
    }
}
