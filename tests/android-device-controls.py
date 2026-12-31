"""Static Android privacy contract. Exercise the native flows separately on a device."""
from pathlib import Path
import re
import unittest
import xml.etree.ElementTree as ET

ROOT = Path("native/android/app/src/main")
ANDROID = "{http://schemas.android.com/apk/res/android}"
SOURCE = (ROOT / "java/app/edusentia/enterprise/neon/MainActivity.java").read_text()

class DeviceControls(unittest.TestCase):
    def test_backup_and_transfer_exclusions(self):
        app = ET.parse(ROOT / "AndroidManifest.xml").find("application")
        self.assertEqual(app.get(ANDROID+"allowBackup"), "false")
        self.assertEqual(app.get(ANDROID+"fullBackupContent"), "false")
        self.assertEqual(app.get(ANDROID+"usesCleartextTraffic"), "false")
        self.assertEqual(app.get(ANDROID+"dataExtractionRules"), "@xml/data_extraction_rules")
        policy = ET.parse(ROOT / "res/xml/data_extraction_rules.xml").getroot()
        self.assertEqual(policy.tag, "data-extraction-rules")
        domains = set("root file database sharedpref external device_root device_file device_database device_sharedpref".split())
        for mode in ("cloud-backup", "device-transfer"):
            with self.subTest(mode=mode):
                self.assertEqual(len(policy.findall(mode)), 1)
                self.assertEqual({(n.tag,n.get("domain"),n.get("path")) for n in policy.find(mode)},
                                 {("exclude",d,".") for d in domains})

    def test_hosted_webview_preserves_picker(self):
        self.assertEqual(re.findall(r"\.setAllowFileAccess\((.*?)\)", SOURCE), ["false"])
        self.assertIn("onShowFileChooser(", SOURCE)
        self.assertIn("Intent.ACTION_OPEN_DOCUMENT", SOURCE)
        self.assertIn("MIXED_CONTENT_NEVER_ALLOW", SOURCE)
        self.assertNotIn(".addJavascriptInterface(", SOURCE)

    def test_javascript_bridges_are_bound_to_the_app_origin_and_main_frame(self):
        # Hosted sign-in, Save As and push consent depend on JavaScript.
        self.assertEqual(re.findall(r"\.setJavaScriptEnabled\((.*?)\)", SOURCE), ["true"])
        manifest = ET.parse(ROOT / "AndroidManifest.xml")
        hosts = [e.get(ANDROID+"host") for e in manifest.findall(".//activity/intent-filter/data")
                 if e.get(ANDROID+"scheme") == "https"]
        self.assertEqual(len(hosts), 1)
        self.assertIn(hosts[0], {"owusuduahephraim1.github.io", "app.edusentia.com"})
        self.assertIn('STAGING_HOST = "edusentia-library-staging.pages.dev"', SOURCE)
        listeners = SOURCE.split("WebViewCompat.addWebMessageListener(")[1:]
        self.assertEqual(len(listeners), 2)
        for name, handler in (("EdusentiaAndroidDownloads", "handleDocumentMessage"),
                              ("EdusentiaAndroidPush", "handleNativePushRequest")):
            with self.subTest(bridge=name):
                block, = [part.split("});", 1)[0] for part in listeners
                          if part.startswith(f'webView, "{name}",')]
                scope, callback = block.split("->", 1)
                self.assertIn('BuildConfig.DEBUG ? Collections.singleton("https://" + STAGING_HOST)'
                              f' : Collections.singleton("https://{hosts[0]}"),', scope)
                guard, body = callback.split("return;", 1)
                self.assertIn("if (!isMainFrame ||", guard)
                self.assertTrue("!isEdusentiaUri(origin)" in guard or
                                ('!"https".equalsIgnoreCase(origin.getScheme())' in guard and
                                 f'!(BuildConfig.DEBUG ? STAGING_HOST : "{hosts[0]}").equalsIgnoreCase(origin.getHost())' in guard))
                self.assertIn("!isEdusentiaUri(Uri.parse(view.getUrl()))", guard)
                self.assertNotIn(handler + "(", guard)
                self.assertIn(handler + "(", body)

    def test_replies_recheck_feature_support(self):
        replies = list(re.finditer(r"reply\.postMessage\(", SOURCE))
        self.assertEqual(len(replies), 2)
        for match in replies:
            before = SOURCE[:match.start()].rstrip().splitlines()[-1].strip()
            self.assertEqual(before, "if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;")

if __name__ == "__main__":
    unittest.main()
