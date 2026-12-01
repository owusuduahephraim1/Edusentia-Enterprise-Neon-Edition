package app.edusentia.enterprise.neon;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Updates a directly-installed Edusentia APK using verified files from edusentia.com.
 *
 * The server controls only version metadata. Installation is allowed only when the
 * downloaded APK matches its SHA-256 AND the pinned permanent signing certificate,
 * package name and increasing version code. The Android OS owns the user-consent step.
 *
 * Google Play installs continue to use Play In-App Updates instead.
 */
final class NativeApkUpdater {
    static final String METADATA_URL = "https://edusentia.com/downloads/android-update.json";
    static final String APK_URL = "https://edusentia.com/downloads/Edusentia-Enterprise-Neon-Android.apk";
    static final String EXPECTED_PACKAGE = "app.edusentia.enterprise.neon";
    static final String EXPECTED_SIGNER_SHA256 =
            "7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C";
    private static final long CHECK_INTERVAL_MS = 6L * 60L * 60L * 1000L;
    private static final long MAX_APK_BYTES = 25L * 1024L * 1024L;
    private static final int MAX_MANIFEST_BYTES = 8192;
    private static final String UPDATE_PREFS = "edusentia-native-apk-updates";
    private static final String LAST_CHECK_KEY = "last-attempt-ms";

    private final Activity activity;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private boolean running;
    private boolean closed;
    private boolean installDialogActive;
    private long lastAttemptMs;
    private File verifiedPendingInstall;
    private File readyToInstall;
    private String readyVersion;

    interface StatusListener {
        void onStatusChanged(String title, String detail);
    }

    private StatusListener statusListener;
    private String statusTitle = "Not checked";
    private String statusDetail = "Automatic checks run on app open at most once every six hours.";

    NativeApkUpdater(Activity activity) {
        this.activity = activity;
        // Persist the retry throttle across normal app restarts, not just Activity resumes.
        lastAttemptMs = activity.getSharedPreferences(UPDATE_PREFS, Context.MODE_PRIVATE)
                .getLong(LAST_CHECK_KEY, 0L);
    }

    void setStatusListener(StatusListener listener) {
        statusListener = listener;
        if (listener != null) listener.onStatusChanged(statusTitle, statusDetail);
    }

    long getLastAttemptMs() {
        return lastAttemptMs;
    }

    boolean hasReadyUpdate() {
        return readyToInstall != null && readyToInstall.isFile();
    }

    void installReadyUpdate() {
        if (closed || installDialogActive || !hasReadyUpdate()) return;
        showInstallOffer(readyToInstall, readyVersion);
    }

    // A user-initiated check deliberately bypasses the six-hour automatic throttle.
    void checkNow() {
        if (closed) return;
        if (isPlayInstalled()) {
            setStatus("Play Store", "This installation is managed by Google Play updates.");
            return;
        }
        if (running) {
            setStatus("In progress", "The current update check or download is still running.");
            return;
        }
        if (installDialogActive) {
            setStatus("Action needed", "Complete or dismiss the open update prompt first.");
            return;
        }
        if (hasReadyUpdate()) {
            installReadyUpdate();
            return;
        }
        startCheck();
    }

    void checkIfDue() {
        if (closed || isPlayInstalled()) return;
        if (verifiedPendingInstall != null) {
            if (Build.VERSION.SDK_INT >= 26 && activity.getPackageManager().canRequestPackageInstalls()) {
                File apk = verifiedPendingInstall;
                verifiedPendingInstall = null;
                requestAndroidInstall(apk);
            }
            return;
        }
        if (hasReadyUpdate()) return;
        long now = System.currentTimeMillis();
        if (running || installDialogActive || (now - lastAttemptMs >= 0
                && now - lastAttemptMs < CHECK_INTERVAL_MS)) return;
        startCheck();
    }

    private void setStatus(String title, String detail) {
        if (closed) return;
        statusTitle = title;
        statusDetail = detail;
        if (statusListener != null) statusListener.onStatusChanged(title, detail);
    }

    private void startCheck() {
        if (closed || running || installDialogActive) return;
        lastAttemptMs = System.currentTimeMillis();
        activity.getSharedPreferences(UPDATE_PREFS, Context.MODE_PRIVATE)
                .edit().putLong(LAST_CHECK_KEY, lastAttemptMs).apply();
        setStatus("Checking...", "Contacting the Edusentia update service.");
        running = true;
        io.execute(() -> {
            try {
                Update release = fetchUpdate();
                if (release.versionCode <= getInstalledVersionCode()) {
                    onMain(() -> setStatus("Up to date", "This is the latest published Edusentia Android version."));
                } else if (isWifiOrEthernet()) {
                    onMain(() -> setStatus("Downloading...", "Downloading Edusentia " + release.versionName + " over Wi-Fi or Ethernet."));
                    downloadAndVerify(release);
                } else {
                    onMain(() -> offerMeteredDownload(release));
                }
            } catch (Exception ignored) {
                onMain(() -> setStatus("Check failed",
                        "The update service could not be reached or the update failed verification. Tap Check now to retry."));
            } finally {
                onMain(() -> running = false);
            }
        });
    }

    private boolean isPlayInstalled() {
        try {
            String installer;
            PackageManager pm = activity.getPackageManager();
            if (Build.VERSION.SDK_INT >= 30) {
                installer = pm.getInstallSourceInfo(activity.getPackageName()).getInstallingPackageName();
            } else {
                installer = pm.getInstallerPackageName(activity.getPackageName());
            }
            return "com.android.vending".equals(installer);
        } catch (Exception ignored) {
            return false;
        }
    }

    private long getInstalledVersionCode() throws Exception {
        PackageInfo info = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private static final class Update {
        final long versionCode;
        final long sizeBytes;
        final String versionName;
        final String sha256;

        Update(long code, long size, String name, String sha) {
            versionCode = code;
            sizeBytes = size;
            versionName = name;
            sha256 = sha;
        }
    }

    private Update fetchUpdate() throws Exception {
        HttpURLConnection connection = openPinnedUrl(METADATA_URL);
        try (InputStream stream = connection.getInputStream()) {
            ByteArrayOutputStream result = new ByteArrayOutputStream();
            byte[] chunk = new byte[2048];
            int read;
            while ((read = stream.read(chunk)) != -1) {
                if (result.size() + read > MAX_MANIFEST_BYTES) throw new Exception("Manifest too large");
                result.write(chunk, 0, read);
            }
            JSONObject json = new JSONObject(result.toString("UTF-8"));
            if (json.getInt("schemaVersion") != 1
                    || !EXPECTED_PACKAGE.equals(json.getString("packageName"))
                    || !APK_URL.equals(json.getString("apkUrl"))) {
                throw new Exception("Untrusted Android update manifest");
            }
            long versionCode = json.getLong("versionCode");
            long sizeBytes = json.getLong("sizeBytes");
            String versionName = json.getString("versionName");
            String sha = json.getString("sha256").toUpperCase(Locale.ROOT);
            if (versionCode <= 0 || sizeBytes < 100000 || sizeBytes > MAX_APK_BYTES
                    || versionName.length() < 1 || versionName.length() > 48
                    || !sha.matches("[0-9A-F]{64}")) {
                throw new Exception("Invalid Android update manifest values");
            }
            return new Update(versionCode, sizeBytes, versionName, sha);
        } finally {
            connection.disconnect();
        }
    }

    private static HttpURLConnection openPinnedUrl(String expectedUrl) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(expectedUrl).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(12000);
        connection.setReadTimeout(25000);
        connection.setRequestProperty("Accept", "application/octet-stream, application/json");
        int status = connection.getResponseCode();
        if (status != HttpURLConnection.HTTP_OK) {
            connection.disconnect();
            throw new Exception("Edusentia update server HTTP " + status);
        }
        return connection;
    }

    private boolean isWifiOrEthernet() {
        try {
            ConnectivityManager cm = (ConnectivityManager) activity.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network network = cm.getActiveNetwork();
            NetworkCapabilities cap = cm.getNetworkCapabilities(network);
            return cap != null && (cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || cap.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET));
        } catch (Exception ignored) {
            return false;
        }
    }

    private void offerMeteredDownload(Update release) {
        if (closed || installDialogActive || activity.isFinishing()) return;
        setStatus("Update available", "Edusentia " + release.versionName
                + " is available. Mobile data requires your approval before downloading.");
        installDialogActive = true;
        new AlertDialog.Builder(activity)
                .setTitle("Edusentia update " + release.versionName)
                .setMessage("An Android update is available. You're not on Wi-Fi. Download this verified update using your current connection?")
                .setPositiveButton("Download update", (dialog, which) -> {
                    installDialogActive = false;
                    startDownload(release);
                })
                .setNegativeButton("Later", (dialog, which) -> installDialogActive = false)
                .setOnCancelListener(dialog -> installDialogActive = false)
                .show();
    }

    private void startDownload(Update release) {
        if (closed || running) return;
        running = true;
        setStatus("Downloading...", "Downloading Edusentia " + release.versionName + " using the approved connection.");
        io.execute(() -> {
            try {
                downloadAndVerify(release);
            } catch (Exception ignored) {
                onMain(() -> setStatus("Check failed",
                        "The downloaded update could not be verified. Tap Check now to retry."));
            } finally {
                onMain(() -> running = false);
            }
        });
    }

    private void downloadAndVerify(Update release) throws Exception {
        File folder = new File(activity.getCacheDir(), "updates");
        if (!folder.exists() && !folder.mkdirs()) throw new Exception("No secure update folder");
        File staged = new File(folder, "edusentia-update.part.apk");
        File ready = new File(folder, "edusentia-update.apk");
        if (staged.exists() && !staged.delete()) throw new Exception("Unable to reset update");
        HttpURLConnection connection = openPinnedUrl(APK_URL);
        try (InputStream input = connection.getInputStream();
             FileOutputStream output = new FileOutputStream(staged)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[64 * 1024];
            int count;
            long total = 0;
            int lastProgress = -10;
            while ((count = input.read(buf)) != -1) {
                total += count;
                if (total > MAX_APK_BYTES || total > release.sizeBytes) {
                    throw new Exception("Unexpected APK size");
                }
                output.write(buf, 0, count);
                digest.update(buf, 0, count);
                int progress = (int) (total * 100 / release.sizeBytes);
                if (progress >= lastProgress + 10 || progress == 100 && lastProgress < 100) {
                    lastProgress = progress;
                    final int visibleProgress = progress;
                    onMain(() -> setStatus("Downloading " + visibleProgress + "%",
                            "Retrieving the signed update for Edusentia " + release.versionName + "."));
                }
            }
            output.flush();
            if (total != release.sizeBytes
                    || !release.sha256.equals(toHex(digest.digest()))) {
                throw new Exception("Android APK checksum mismatch");
            }
        } catch (Exception error) {
            staged.delete();
            throw error;
        } finally {
            connection.disconnect();
        }

        onMain(() -> setStatus("Verifying...", "Checking APK identity, signature and checksum."));
        verifyArchive(staged, release.versionCode);
        if (ready.exists() && !ready.delete()) throw new Exception("Cannot replace cached update");
        if (!staged.renameTo(ready)) throw new Exception("Cannot finalize verified update");
        onMain(() -> {
            readyToInstall = ready;
            readyVersion = release.versionName;
            setStatus("Ready to install", "Edusentia " + release.versionName
                    + " was downloaded and cryptographically verified. Android installation requires your approval.");
            showInstallOffer(ready, release.versionName);
        });
    }

    private void verifyArchive(File apk, long expectedVersion) throws Exception {
        PackageManager pm = activity.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28
                ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (archive == null || !EXPECTED_PACKAGE.equals(archive.packageName)) {
            throw new Exception("Wrong Android package identity");
        }
        long version = Build.VERSION.SDK_INT >= 28
                ? archive.getLongVersionCode() : archive.versionCode;
        if (version != expectedVersion || version <= getInstalledVersionCode()) {
            throw new Exception("Android update version is not newer");
        }
        Signature[] signatures;
        if (Build.VERSION.SDK_INT >= 28) {
            if (archive.signingInfo == null) throw new Exception("Missing APK signature");
            signatures = archive.signingInfo.getApkContentsSigners();
        } else {
            signatures = archive.signatures;
        }
        if (signatures == null || signatures.length != 1
                || !EXPECTED_SIGNER_SHA256.equals(
                    toHex(MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray())))) {
            throw new Exception("Android certificate does not match permanent signing identity");
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder value = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) value.append(String.format(Locale.ROOT, "%02X", b & 0xff));
        return value.toString();
    }

    private void showInstallOffer(File apk, String version) {
        if (closed || activity.isFinishing() || installDialogActive) return;
        installDialogActive = true;
        new AlertDialog.Builder(activity)
                .setTitle("Edusentia " + version + " is ready")
                .setMessage("The updated Android app was downloaded and verified. Install it now? Android may request your confirmation. Your existing app data is kept during a compatible update.")
                .setPositiveButton("Install update", (dialog, which) -> {
                    installDialogActive = false;
                    requestAndroidInstall(apk);
                })
                .setNegativeButton("Later", (dialog, which) -> installDialogActive = false)
                .setOnCancelListener(dialog -> installDialogActive = false)
                .show();
    }

    private void requestAndroidInstall(File apk) {
        if (closed || activity.isFinishing() || !apk.isFile()) return;
        try {
            if (Build.VERSION.SDK_INT >= 26
                    && !activity.getPackageManager().canRequestPackageInstalls()) {
                verifiedPendingInstall = apk;
                setStatus("Permission needed",
                        "Allow Edusentia to install apps from this source, then return to confirm installation.");
                new AlertDialog.Builder(activity)
                        .setTitle("Allow Edusentia updates")
                        .setMessage("Android needs your permission to install updates provided by Edusentia. Enable 'Allow from this source', then return to Edusentia. Android will still ask you to confirm installation.")
                        .setPositiveButton("Open settings", (dialog, which) -> {
                            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + activity.getPackageName()));
                            try { activity.startActivity(settings); }
                            catch (ActivityNotFoundException ignored) {
                                Toast.makeText(activity, "Open Android settings to allow app updates.",
                                        Toast.LENGTH_LONG).show();
                            }
                        })
                        .setNegativeButton("Later", (dialog, which) -> verifiedPendingInstall = null)
                        .show();
                return;
            }
            Uri uri = FileProvider.getUriForFile(activity,
                    activity.getPackageName() + ".updates", apk);
            Intent installer = new Intent(Intent.ACTION_VIEW);
            installer.setDataAndType(uri, "application/vnd.android.package-archive");
            installer.setClipData(ClipData.newRawUri("Edusentia verified update", uri));
            installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(installer);
            setStatus("Android approval", "Confirm the Edusentia update in Android's installer.");
        } catch (Exception ignored) {
            setStatus("Installation unavailable",
                    "Android could not open the system installer. Tap Updates to try again.");
            Toast.makeText(activity, "Unable to open Android's installer. Try again later.",
                    Toast.LENGTH_LONG).show();
        }
    }

    private void onMain(Runnable task) {
        activity.runOnUiThread(() -> { if (!closed && !activity.isFinishing()) task.run(); });
    }

    void shutdown() {
        closed = true;
        io.shutdownNow();
    }
}
