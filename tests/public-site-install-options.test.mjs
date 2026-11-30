import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const page=fs.readFileSync("public-site/index.html","utf8");
const styles=fs.readFileSync("public-site/styles.css","utf8");

test("public homepage keeps direct access while explaining optional Android and Windows PWA installs",()=>{
  assert.match(page,/class="nav-cta" href="https:\/\/app\.edusentia\.com\//);
  assert.match(page,/id="install"/);
  assert.match(page,/Install on Android/);
  assert.match(page,/Install on Windows/);
  assert.match(page,/Install app/);
  assert.match(page,/Add to Home screen/);
  assert.match(page,/Install this site as an app/);
  assert.match(page,/Installation is optional/);
  assert.match(page,/class="install-device__button" href="https:\/\/app\.edusentia\.com\//);
  assert.doesNotMatch(page,/href="[^"]+\.(?:apk|exe|msix)"/i,"Do not advertise nonexistent native installers");
  assert.match(styles,/\.install-section__grid\{/);
  assert.match(styles,/@media\(max-width:720px\)/);
});
