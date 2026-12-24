// 打開旅攜歸並進入旅程：有旅程時打開最近的一份，沒有時建立東京範例。
// 用 el.click() 點，滑鼠才不會停在畫面上，影響之後的 hover 測試
module.exports = async function openTrip(page, url) {
    await page.goto(url);
    const target = page.locator('.home .lr .hit').or(page.locator('.home button', { hasText: '建立東京範例' })).first();
    await target.waitFor();
    // 伺服器先產生的畫面還沒有綁定事件，所以點到離開首頁為止
    for (let i = 0; i < 40 && (await page.locator('.home').count()); i++) {
        await target.evaluate((el) => el.click(), null, { timeout: 500 }).catch(() => {});
        await page.waitForTimeout(100);
    }
    await page.locator('.home').waitFor({ state: 'detached' });
};
