import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const pages = ["applicant-status","applicant-setup","admin-setup","platform-saas-admin","index"];
test("existing shared config loads the same eye feature without altering protected auth documents", () => {
  const config = read("frontend/config.js");
  assert.match(config, /revealStyle\.href = "password-visibility\.css\?v=20261213-eye-v1"/);
  assert.match(config, /revealScript\.src = "password-visibility\.js\?v=20261213-eye-v1"/);
  for (const page of pages) {
    const html = read("frontend/" + page + ".html");
    assert.match(html, /src="config\.js"/);
    assert.doesNotMatch(html, /password-visibility\.(?:js|css)/);
  }
});
test("status, setup and platform password fields stay hidden by default", () => {
  for (const [page, ids] of [
    ["applicant-status", ["applicantLoginPassword"]],
    ["applicant-setup", ["applicantPassword", "applicantConfirm"]],
    ["admin-setup", ["setupPassword", "setupConfirm"]],
    ["platform-saas-admin", ["paPassword"]]
  ]) for (const id of ids)
    assert.match(read("frontend/" + page + ".html"), new RegExp('id="' + id + '" type="password"'));
});
test("eye buttons are keyboard-accessible, support dynamic fields and never send passwords", () => {
  const source = read("frontend/password-visibility.js");
  assert.match(source, /button\.type = "button"/);
  assert.match(source, /input\.type = input\.type === "password" \? "text" : "password"/);
  assert.match(source, /aria-controls/);
  assert.match(source, /aria-pressed/);
  assert.match(source, /MutationObserver/);
  assert.match(source, /input\.closest\("\.password-wrap, \.eds-password-reveal-wrap"\)/);
  assert.doesNotMatch(source, /localStorage|sessionStorage|console\.log|sendBeacon|fetch\(/);
});
test("existing school login eye is preserved, and PWA precaches feature assets", () => {
  assert.match(read("frontend/index.html"), /id="togglePassword"/);
  assert.match(read("frontend/app.js"), /byId\("togglePassword"\)\?\.addEventListener/);
  const sw = read("frontend/service-worker.js");
  assert.match(sw, /password-visibility\.js\?v=20261213-eye-v1/);
  assert.match(sw, /password-visibility\.css\?v=20261213-eye-v1/);
});
