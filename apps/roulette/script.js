const STORAGE_KEY = "roulette:items";
const REMOVE_WINNER_STORAGE_KEY = "roulette:removeWinner";
const AUTO_STOP_STORAGE_KEY = "roulette:autoStopMs";
const DEFAULT_AUTO_STOP_MS = 3000;
const MIN_ITEMS_TO_SPIN = 2;
// 自由回転中の速度（度/秒）
const FREE_SPIN_DEG_PER_SEC = 600;
// 自動停止までの時間のうち、減速にあてる割合と、減速中に余分に回す回転数
// （選んだ秒数ちょうどで止まるよう、自由回転と減速の時間を内分する）
const AUTO_STOP_DECEL_RATIO = 0.6;
const AUTO_STOP_DECEL_TURNS = 2;
// 当たりの位置は3時方向（右側）。文字の向きをそろえるための基準角度
const POINTER_ANGLE = 0;
// 項目数に関わらず隣り合う色が重複しないよう、黄金角で色相をずらして割り当てる
const GOLDEN_ANGLE = 137.508;
const LABEL_RADIUS = 60;
const LABEL_MAX_LENGTH = 2 * Math.min(LABEL_RADIUS - 18, 88 - LABEL_RADIUS);

function colorForIndex(index) {
  const hue = (index * GOLDEN_ANGLE) % 360;
  return `hsl(${hue}, 68%, 55%)`;
}

const wheelSvg = document.getElementById("wheelSvg");
const wheelSlices = document.getElementById("wheelSlices");
const spinBtn = document.getElementById("spinBtn");
const resultText = document.getElementById("resultText");
const itemForm = document.getElementById("itemForm");
const itemInput = document.getElementById("itemInput");
const itemList = document.getElementById("itemList");
const clearItemsBtn = document.getElementById("clearItemsBtn");
const removeWinnerToggle = document.getElementById("removeWinnerToggle");
const autoStopSelect = document.getElementById("autoStopSelect");

let items = loadItems();
let currentRotation = 0;
let spinPhase = "idle"; // idle | spinning
let freeSpinFrameId = null;
let freeSpinStartTime = 0;
let freeSpinStartRotation = 0;
let autoStopTimerId = null;
let autoStopDecelMs = 0;
let pendingRemoval = null; // { index, value }

function loadItems() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch (error) {
    return [];
  }
}

function saveItems() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch (error) {
    // localStorageが使えない場合は保存をあきらめる
  }
}

function loadRemoveWinnerSetting() {
  try {
    return localStorage.getItem(REMOVE_WINNER_STORAGE_KEY) === "true";
  } catch (error) {
    return false;
  }
}

function saveRemoveWinnerSetting() {
  try {
    localStorage.setItem(REMOVE_WINNER_STORAGE_KEY, String(removeWinnerToggle.checked));
  } catch (error) {
    // localStorageが使えない場合は保存をあきらめる
  }
}

removeWinnerToggle.checked = loadRemoveWinnerSetting();
removeWinnerToggle.addEventListener("change", saveRemoveWinnerSetting);

function loadAutoStopMs() {
  try {
    const saved = Number(localStorage.getItem(AUTO_STOP_STORAGE_KEY));
    const hasOption = Array.from(autoStopSelect.options).some((option) => Number(option.value) === saved);
    return hasOption ? saved : DEFAULT_AUTO_STOP_MS;
  } catch (error) {
    return DEFAULT_AUTO_STOP_MS;
  }
}

function saveAutoStopMs() {
  try {
    localStorage.setItem(AUTO_STOP_STORAGE_KEY, autoStopSelect.value);
  } catch (error) {
    // localStorageが使えない場合は保存をあきらめる
  }
}

autoStopSelect.value = String(loadAutoStopMs());
autoStopSelect.addEventListener("change", saveAutoStopMs);

function polarPoint(angleDeg, radius) {
  const angleRad = (angleDeg * Math.PI) / 180;
  return {
    x: 100 + radius * Math.cos(angleRad),
    y: 100 + radius * Math.sin(angleRad),
  };
}

function truncateToFit(textEl, fullText, maxLength) {
  textEl.textContent = fullText;
  if (textEl.getComputedTextLength() <= maxLength) return;

  let lo = 0;
  let hi = fullText.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    textEl.textContent = fullText.slice(0, mid) + "…";
    if (textEl.getComputedTextLength() <= maxLength) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  textEl.textContent = lo === 0 ? "…" : fullText.slice(0, lo) + "…";
}

function renderWheel() {
  wheelSlices.innerHTML = "";

  if (items.length === 0) {
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", "100");
    text.setAttribute("y", "100");
    text.setAttribute("class", "wheel-empty-text");
    text.textContent = "項目を追加してください";
    wheelSlices.appendChild(text);
    return;
  }

  const sliceAngle = 360 / items.length;

  items.forEach((item, index) => {
    const startAngle = POINTER_ANGLE + index * sliceAngle;
    const endAngle = startAngle + sliceAngle;
    const midAngle = startAngle + sliceAngle / 2;
    const largeArc = sliceAngle > 180 ? 1 : 0;

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");

    if (items.length === 1) {
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", "100");
      circle.setAttribute("cy", "100");
      circle.setAttribute("r", "94");
      circle.setAttribute("fill", colorForIndex(index));
      wheelSlices.appendChild(circle);
    } else {
      const start = polarPoint(startAngle, 94);
      const end = polarPoint(endAngle, 94);
      const d = `M 100 100 L ${start.x} ${start.y} A 94 94 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
      path.setAttribute("d", d);
      path.setAttribute("fill", colorForIndex(index));
      wheelSlices.appendChild(path);
    }

    const labelPos = polarPoint(midAngle, LABEL_RADIUS);
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", String(labelPos.x));
    text.setAttribute("y", String(labelPos.y));
    text.setAttribute("class", "wheel-slice-text");
    text.setAttribute("transform", `rotate(${midAngle}, ${labelPos.x}, ${labelPos.y})`);
    wheelSlices.appendChild(text);
    truncateToFit(text, item, LABEL_MAX_LENGTH);
  });
}

function renderItemList() {
  itemList.innerHTML = "";

  if (items.length === 0) {
    const hint = document.createElement("li");
    hint.className = "empty-hint";
    hint.textContent = "まだ項目がありません";
    itemList.appendChild(hint);
  }

  items.forEach((item, index) => {
    const row = document.createElement("li");
    row.className = "item-row";

    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = colorForIndex(index);

    const name = document.createElement("span");
    name.className = "item-name";
    name.textContent = item;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "remove-btn";
    removeBtn.textContent = "×";
    removeBtn.dataset.index = String(index);
    removeBtn.setAttribute("aria-label", "削除");

    row.append(swatch, name, removeBtn);
    itemList.appendChild(row);
  });

  updateSpinButton();
}

function updateSpinButton() {
  if (spinPhase === "idle") {
    spinBtn.textContent = "ルーレットを回す";
    spinBtn.disabled = items.length < MIN_ITEMS_TO_SPIN;
  } else {
    spinBtn.textContent = "ルーレットを止める";
    spinBtn.disabled = spinPhase === "stopping";
  }
}

function render() {
  renderWheel();
  renderItemList();
}

function addItem(rawValue) {
  const value = rawValue.trim();
  if (!value) return;

  items.push(value);
  saveItems();
  render();
}

function removeItem(index) {
  items.splice(index, 1);
  saveItems();
  render();
}

itemForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (spinPhase !== "idle") return;
  addItem(itemInput.value);
  itemInput.value = "";
  itemInput.focus();
});

itemList.addEventListener("click", (event) => {
  if (spinPhase !== "idle") return;
  const target = event.target;
  if (!target.matches(".remove-btn")) return;
  removeItem(Number(target.dataset.index));
});

clearItemsBtn.addEventListener("click", () => {
  if (spinPhase !== "idle") return;
  if (items.length === 0) return;
  if (!window.confirm("登録した項目をすべて削除しますか？")) return;

  items = [];
  pendingRemoval = null;
  saveItems();
  render();
  resultText.textContent = "";
});

function applyPendingRemoval() {
  if (!pendingRemoval) return;
  const { index, value } = pendingRemoval;
  pendingRemoval = null;
  if (items[index] === value) {
    removeItem(index);
  }
}

function startFreeSpin() {
  if (spinPhase !== "idle") return;

  if (removeWinnerToggle.checked) {
    applyPendingRemoval();
  }
  if (items.length < MIN_ITEMS_TO_SPIN) return;

  spinPhase = "spinning";
  resultText.textContent = "";
  updateSpinButton();

  freeSpinStartRotation = currentRotation;
  freeSpinStartTime = performance.now();

  function step(now) {
    const elapsedSec = (now - freeSpinStartTime) / 1000;
    currentRotation = freeSpinStartRotation + elapsedSec * FREE_SPIN_DEG_PER_SEC;
    wheelSvg.style.transform = `rotate(${currentRotation}deg)`;
    freeSpinFrameId = requestAnimationFrame(step);
  }
  freeSpinFrameId = requestAnimationFrame(step);

  // 選んだ秒数ちょうどで止まるよう、自由回転と減速の時間を内分する
  const totalMs = Number(autoStopSelect.value);
  autoStopDecelMs = Math.round(totalMs * AUTO_STOP_DECEL_RATIO);
  const freeSpinMs = totalMs - autoStopDecelMs;
  autoStopTimerId = setTimeout(autoStop, freeSpinMs);
}

function pickWinnerAndTargetRotation(extraTurns) {
  const winnerIndex = Math.floor(Math.random() * items.length);
  const sliceAngle = 360 / items.length;
  const winnerMidAngle = POINTER_ANGLE + winnerIndex * sliceAngle + sliceAngle / 2;

  const base = Math.floor(currentRotation / 360) * 360;
  const desiredMod = (((POINTER_ANGLE - winnerMidAngle) % 360) + 360) % 360;
  let nextRotation = base + extraTurns * 360 + desiredMod;
  if (nextRotation < currentRotation) {
    nextRotation += 360;
  }
  return { winnerIndex, nextRotation };
}

function finalizeSpin(winnerIndex) {
  spinPhase = "idle";
  resultText.textContent = items[winnerIndex];

  if (removeWinnerToggle.checked) {
    pendingRemoval = { index: winnerIndex, value: items[winnerIndex] };
  }
  updateSpinButton();
}

function stopSpin() {
  if (spinPhase !== "spinning") return;

  cancelAnimationFrame(freeSpinFrameId);
  freeSpinFrameId = null;
  clearTimeout(autoStopTimerId);
  autoStopTimerId = null;

  const { winnerIndex, nextRotation } = pickWinnerAndTargetRotation(0);
  currentRotation = nextRotation;

  // ボタンで止めたときはすぐに止める（アニメーションなしで即座に当たりの位置へ合わせる）
  wheelSvg.style.transform = `rotate(${currentRotation}deg)`;
  finalizeSpin(winnerIndex);
}

function autoStop() {
  if (spinPhase !== "spinning") return;

  cancelAnimationFrame(freeSpinFrameId);
  freeSpinFrameId = null;
  autoStopTimerId = null;

  const { winnerIndex, nextRotation } = pickWinnerAndTargetRotation(AUTO_STOP_DECEL_TURNS);
  currentRotation = nextRotation;

  // 時間経過で自動的に止まるときは、ルーレットらしく徐々に減速させる
  spinPhase = "stopping";
  updateSpinButton();

  wheelSvg.style.transition = `transform ${autoStopDecelMs}ms cubic-bezier(0.17, 0.67, 0.12, 0.99)`;
  wheelSvg.style.transform = `rotate(${currentRotation}deg)`;

  wheelSvg.addEventListener(
    "transitionend",
    () => {
      wheelSvg.style.transition = "";
      finalizeSpin(winnerIndex);
    },
    { once: true }
  );
}

spinBtn.addEventListener("click", () => {
  if (spinPhase === "idle") {
    startFreeSpin();
  } else if (spinPhase === "spinning") {
    stopSpin();
  }
});

render();
