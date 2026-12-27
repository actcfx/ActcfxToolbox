// 短網址和分享題目的後端測試。每次執行都要用新的資料，因為會測試每分鐘的次數限制。用法（在 repo 根目錄）：
//   npx wrangler dev --port 3990 --persist-to /tmp/short-link-test --var SHORT_LINK_PASSWORD:"測試 password"
//   node projects/short-link/tests/e2e/api.mjs [http://127.0.0.1:3990]
import assert from "node:assert/strict";

const base = process.argv[2] ?? "http://127.0.0.1:3990";
const PASSWORD = "測試 password";
const run = Date.now().toString(36);
const auth = (password) => ({ authorization: `Bearer ${encodeURIComponent(password)}` });
const api = (path, { password, ...init } = {}) => fetch(`${base}/short-link/api/${path}`, { ...init, headers: { ...(password ? auth(password) : {}), ...init.headers } });
const shorten = (url, password = PASSWORD) => api("links", { method: "POST", password, body: JSON.stringify({ url }) });
const custom = (url, code) => api("links", { method: "POST", password: PASSWORD, body: JSON.stringify({ url, code }) });
const share = (body) => api("quizzes", { method: "POST", body });
const open = (code, init) => fetch(`${base}/s/${code}`, { redirect: "manual", ...init });

// 短網址
assert.equal((await api("links")).status, 401);
assert.deepEqual(await (await api("links", { password: PASSWORD })).json(), [], "請用新的資料執行");
const url = `https://zh.wikipedia.org/wiki/群?run=${run}#定義`;
const made = await shorten(url);
assert.equal(made.status, 201);
const link = await made.json();
assert.match(link.code, /^[a-hjkmnp-z2-9]{6}$/);
assert.equal((await (await shorten(url)).json()).code, link.code, "相同的網址用同一個代碼");
const other = await (await shorten(`example.com/${run}`)).json();
assert.equal(other.url, `https://example.com/${run}`);
assert.deepEqual((await (await api("links", { password: PASSWORD })).json()).map((l) => l.code), [other.code, link.code], "新的在前");
for (const bad of ["javascript:alert(1)", "hello", "", null, `${base}/s/${link.code}`, `https://a.com/${"x".repeat(8000)}`]) assert.equal((await shorten(bad)).status, 400, String(bad).slice(0, 40));
console.log("PASS create, reuse, list, reject bad URLs");

const opened = await open(link.code);
assert.deepEqual([opened.status, opened.headers.get("location"), opened.headers.get("cache-control")], [302, new URL(url).href, "no-store"]);
assert.equal((await open(link.code.toUpperCase())).status, 302, "大寫也可以");
assert.equal((await open(link.code, { method: "HEAD" })).status, 302);
const missing = await open("zzzzzz");
assert.equal(missing.status, 404);
assert.match(missing.headers.get("content-type"), /html/, "找不到時顯示 404 頁面");
assert.equal((await open("a/b")).status, 404);
assert.equal((await api(`links/${link.code}`, { method: "DELETE" })).status, 401, "沒有密碼不能刪除");
assert.equal((await api(`links/${link.code}`, { method: "DELETE", password: PASSWORD })).status, 204);
assert.deepEqual([(await open(link.code)).status, (await api(`links/${link.code}`, { method: "DELETE", password: PASSWORD })).status], [404, 404]);
console.log("PASS redirect, 404 page, delete");

// 自訂代碼
const page = `https://example.com/custom/${run}`;
const named = await custom(page, " My-Link ");
assert.deepEqual([named.status, await named.json()], [201, { code: "my-link", url: page }], "去掉空白，改成小寫");
assert.deepEqual(await (await custom(page, "a")).json(), { code: "a", url: page }, "同一個網址可以有很多個代碼");
assert.deepEqual([(await custom(page, "MY-LINK")).status, (await (await api("links", { password: PASSWORD })).json()).length], [201, 3], "相同的網址和代碼不會重複新增");
const random = await (await custom(page, "")).json();
assert.match(random.code, /^[a-hjkmnp-z2-9]{6}$/, "沒有代碼時用隨機的代碼");
assert.deepEqual([(await (await shorten(page)).json()).code, (await (await custom(page, "  ")).json()).code], [random.code, random.code]);
const taken = await custom(`${page}/other`, "my-link");
assert.deepEqual([taken.status, await taken.json()], [409, { error: "code taken" }]);
for (const bad of ["-a", "a-", "-", "a b", "a_b", "中文", "a/b", "a".repeat(33), 123, null, {}, false]) {
    const r = await custom(page, bad);
    assert.deepEqual([r.status, await r.json()], [400, { error: "bad code" }], String(bad));
}
assert.deepEqual(await (await custom(`${base}/s/my-link`, "loop")).json(), { error: "bad url" }, "不能指到短網址");
for (const code of ["my-link", "My-Link", "a", random.code]) assert.equal((await open(code)).headers.get("location"), page, code);
const long = "x".repeat(32);
assert.deepEqual([(await custom(page, long)).status, (await open(long)).status], [201, 302]);
const race = await Promise.all(Array.from({ length: 8 }, (_, i) => custom(`${page}/${i}`, "race").then((r) => r.status)));
assert.deepEqual(race.sort(), [201, ...Array(7).fill(409)], "同時建立時只有一個成功");
for (const code of ["my-link", "a", random.code, long, "race"]) assert.equal((await api(`links/${code}`, { method: "DELETE", password: PASSWORD })).status, 204, code);
assert.deepEqual([(await open("my-link")).status, (await api("links/my-link", { method: "DELETE", password: PASSWORD })).status], [404, 404]);
console.log("PASS custom codes");

// 分享題目：不用密碼
const quiz = `# 小考 ${run}\n\n## <script>alert(1)</script> 是第幾類？\n- (x) I\n- ( ) II\n`;
const shared = await share(quiz);
assert.equal(shared.status, 201);
const { code } = await shared.json();
assert.equal((await (await share(quiz)).json()).code, code, "相同的題目用同一個代碼");
const read = await api(`quizzes/${code}`);
assert.equal(await read.text(), quiz);
assert.deepEqual([read.headers.get("content-type"), read.headers.get("x-content-type-options")], ["text/plain; charset=utf-8", "nosniff"]);
assert.equal((await open(code)).headers.get("location"), `/quiz/#/s/${code}`);
assert.equal((await api(`quizzes/${other.code}`)).status, 404, "不能從題目的網址讀取短網址");
assert.equal((await api(`links/${code}`, { method: "DELETE", password: PASSWORD })).status, 404, "不能從短網址刪除題目");
assert.equal((await custom(url, code)).status, 409, "自訂代碼不能取代題目");
assert.equal(await (await api(`quizzes/${code}`)).text(), quiz);
assert.equal((await (await api("links", { password: PASSWORD })).json()).length, 1, "清單不包含題目");
assert.equal((await share("只有文字")).status, 400);
assert.equal((await share(`## a\n${"字".repeat(33_400)}`)).status, 413);
assert.deepEqual([(await api("nothing")).status, (await api("quizzes/bad")).status, (await api("quizzes")).status], [404, 404, 404]);
console.log("PASS share and read a quiz, size limit");

// 次數限制放在最後。前面已經新增 2 次題目，輸入錯誤 2 次密碼
const many = await Promise.all(Array.from({ length: 12 }, (_, i) => share(`## ${run} ${i}`).then((r) => r.status)));
assert.deepEqual([many.filter((s) => s === 201).length, many.filter((s) => s === 429).length], [8, 4], "每分鐘 10 份題目");
const guesses = await Promise.all(Array.from({ length: 20 }, (_, i) => api("links", { password: `x${i}` }).then((r) => r.status)));
assert.deepEqual([guesses.filter((s) => s === 401).length, guesses.filter((s) => s === 429).length], [8, 12], "每分鐘錯 10 次密碼");
assert.equal((await api("links", { password: PASSWORD })).status, 429, "錯太多次後，正確的密碼也要等");
assert.equal((await open(other.code)).status, 302, "不影響已經建立的短網址");
console.log("PASS rate limits");
