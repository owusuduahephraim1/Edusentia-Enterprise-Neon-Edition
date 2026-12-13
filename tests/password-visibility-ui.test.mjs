import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const pages = ["applicant-status","applicant-setup","admin-setup","platform-saas-admin","index"];
test("each authentication entry point loads the same password eye control", () => {
  for (const page of pages) {
    const html = read("frontend/" + page + ".html");
    assert.match(html, /password-visibility\.css\?v=20261213-eye-v1/);
    assert.match(html, /password-visibility\.js\?v=20261213-eye-v1/);
  }
});
test("status, setup and platform password fields remain concealed initially", () => {
  for (const [page, ids] of [
    ["applicant-status", ["applicantLoginPassword"]],
    ["applicant-setup", ["applicantPassword", "applicantConfirm"]],
    ["admin-setup", ["setupPassword", "setupConfirm"]],
    ["platform-saas-admin", ["paPassword"]]
  ]) for (const id of ids)
    assert.match(read("frontend/" + page + ".html"), new RegExp('id="' + id + '" type="password"'));
});
test("eyes use buttons, correct ARIA state and click-only toggling", () => {
  const source = read("frontend/password-visibility.js");
  assert.match(source, /button\.type = "button"/);
  assert.match(source, /input\.type = input\.type === "password" \? "text" : "password"/);
  assert.match(source, /aria-controls/);
  assert.match(source, /aria-pressed/);
  assert.match(source, /MutationObserver/);
  assert.match(source, /input\.closest\("\.password-wrap, \.eds-password-reveal-wrap"\)/);
  assert.doesNotMatch(source, /localStorage|sessionStorage|console\.log|sendBeacon|fetch\(/);
});
test("no duplicate school login toggle and shell includes new resources", () => {
  assert.match(read("frontend/index.html"), /id="togglePassword"/);
  assert.match(read("frontend/app.js"), /byId\("togglePassword"\)\?\.addEventListener/);
  assert.match(read("frontend/service-worker.js"), /password-visibility\.js\?v=20261213-eye-v1/);
  assert.match(read("frontend/service-worker.js"), /password-visibility\.css\?v=20261213-eye-v1/);
});
