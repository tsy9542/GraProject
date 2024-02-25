//註冊登入畫面
const registerBtn = document.getElementById("registerBtn");

document.getElementById('registerBtn').addEventListener('click', function() {
    window.location.href = "/signup";
});

//點數顯示隱藏
const pointImage = document.getElementById("pointImage");
const rectangle_point = document.getElementById("rectangle_point");

pointImage.addEventListener("mouseenter", () => {
    rectangle_point.style.visibility = "visible";
});

pointImage.addEventListener("mouseleave", () => {
    rectangle_point.style.visibility = "hidden";
});

// 設定初始點數
let currentPoints = 2;

// 設定倒數時間（秒）
let countdownSeconds = currentPoints * 24 * 60 * 60; // 小時

// 取得倒數元素
const countdownElement = document.getElementById("countdown");
// 取得顯示點數的元素
const currentPointsElement = document.getElementById("currentPoints");

// 更新倒數和點數
function updateCountdown() {
    // 將總秒數轉換為時、分、秒
    const hours = Math.floor(countdownSeconds / 3600);
    const minutes = Math.floor((countdownSeconds % 3600) / 60);
    const seconds = countdownSeconds % 60;

    // 顯示倒數時間
    countdownElement.textContent = `目前點數剩餘: ${hours}:${minutes}:${seconds}`;
    
    // 顯示點數
    currentPointsElement.textContent = currentPoints;

    // 每秒更新一次
    countdownSeconds--;

    // 倒數結束時的處理（這裡可以根據需求進行修改）
    if (countdownSeconds < 0) {
        clearInterval(countdownInterval);
        countdownElement.textContent = "倒數結束";
    }
}

// 啟動倒數計時器
const countdownInterval = setInterval(updateCountdown, 1000);

// 初始呼叫一次，避免刷新頁面時倒數顯示問題
updateCountdown();