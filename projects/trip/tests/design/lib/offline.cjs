// 讓測試固定使用範例資料，不受本機金鑰影響（也不會用到付費的 API）：
//   - 路線和地點搜尋當作沒有設定，交通時間用範例資料
//   - 不載入 Google 地圖，改用依經緯度投影的備用地圖
// target 是 page 或 context；要在 goto 之前呼叫。之後再加的 route 會先執行，所以測試還是可以自己模擬 API
module.exports = async function offline(target) {
    await target.route('**/trip/api/config', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ routes: false, places: false, jpTransit: false }) }),
    );
    await target.route(/maps\.googleapis\.com/, (route) => route.abort());
};
