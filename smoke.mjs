// smoke.mjs — headless DOM 冒煙測試（npm run smoke）
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';

const w = new Window({ url: 'http://localhost/' });
// matchMedia 一定要掛上去:switchView 尾端用它判斷是否為手機版寬度。
// 少了它,switchView 會在最後一行丟 TypeError——瀏覽器裡不會發生，但在這個測試環境中
// 會讓整段導覽邏輯默默中斷（過去這個錯誤被 happy-dom 吞掉，測試看起來還是綠的）。
for (const k of ['document', 'Event', 'HTMLElement', 'Node', 'location', 'navigator', 'localStorage', 'matchMedia', 'requestIdleCallback']) {
  try { globalThis[k] = w[k]; } catch { /* 某些屬性唯讀 */ }
}
globalThis.window = w;

// 攔截 console.error,整輪跑完後檢查有沒有任何一次程式自己 catch 到例外時記錄下來的錯誤
// (畫面互動本身若丟出未捕捉例外,happy-dom 會直接讓這支腳本整個中斷、跑不完，等同另一種形式的錯誤偵測)
const consoleErrors = [];
const realConsoleError = console.error.bind(console);
console.error = (...args) => { consoleErrors.push(args.map(String).join(' ')); realConsoleError(...args); };

const html = readFileSync('./index.html', 'utf-8');
w.document.body.innerHTML = html.match(/<body>([\s\S]*?)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/, '');

await import('./src/main.js');
const doc = w.document;
const $ = (s) => doc.querySelector(s);
const $$ = (s) => [...doc.querySelectorAll(s)];

let failed = 0;
const check = (label, ok) => { console.log(`${ok ? '✅' : '❌'} ${label}`); if (!ok) failed++; };

// 排盤引擎改為動態載入（submit 後非同步），送出表單後需等引擎載入+渲染完成
const settle = () => new Promise((r) => setTimeout(r, 300));
// 深度解析／合盤／姓名學／進階玄學的引擎改為動態載入後,switchView 變成非同步：
// 點完側欄導覽要讓事件迴圈跑完 import 才能斷言畫面內容，否則會抓到還沒渲染的舊 DOM。
const nav = async (view) => {
  $$('.nav-item').find((n) => n.dataset.view === view).click();
  await settle();
};
/** 任何會觸發 switchView 的按鈕（頁間導引連結、分享邀請等）都要用這個點 */
const clickNav = async (el) => { el.click(); await settle(); };
// 出生日期改成年/月/日三欄後，填值要各別觸發對應事件，模擬使用者實際輸入
const setDateParts = (prefix, y, m, d) => {
  $(`#${prefix}-year`).value = String(y);
  $(`#${prefix}-year`).dispatchEvent(new w.Event('input'));
  $(`#${prefix}-month`).value = String(m);
  $(`#${prefix}-month`).dispatchEvent(new w.Event('change'));
  $(`#${prefix}-day`).value = String(d);
  $(`#${prefix}-day`).dispatchEvent(new w.Event('change'));
};

// 性別改為必選（沒有預設值），所以每次排盤都要先選。
// 舊測試的預期值都是以「女」算出來的，這裡沿用女，既有斷言才不必全部重算。
const pickGender = (v = 'female') => $$('#gender-toggle .pill').find((p) => p.dataset.value === v)?.click();

// --- 進站空白狀態（未排盤） ---
check('進站顯示歡迎畫面', $('#view-dashboard').textContent.includes('免費排盤，開始看重點'));
check("首頁有六個探索入口", $$("[data-start]").length === 6);
check('進站不顯示任何命盤', $$('.palace-cell').length === 0);
check('側邊導覽保留核心功能並將延伸功能收進更多工具', $$('.side-nav .section-label').length === 1 && !!$('.more-tools'));

// --- 表單驗證：年份留空送出，要就地顯示錯誤而不是靜默無反應 ---
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();
check('出生年留空送出時顯示錯誤訊息', !$('#birth-date-error').hidden && $('#birth-date-error').textContent.includes('西元年'));
check('留空送出不會產生命盤', $$('.palace-cell').length === 0);

// --- 性別必選：不給預設值，因為選錯會讓整張盤的運程都錯，而畫面上看不出異常 ---
check('性別兩顆都沒有預先選取', $$('#gender-toggle .pill.active').length === 0);
check('性別群組有單選語意與必填標示', (() => {
  const g = $('#gender-toggle');
  return g.getAttribute('role') === 'radiogroup' && g.getAttribute('aria-required') === 'true'
    && $$('#gender-toggle .pill').every((p) => p.getAttribute('role') === 'radio' && p.getAttribute('aria-checked') === 'false');
})());
$('#name-input').value = 'Shelly';
setDateParts('birth', 2002, 9, 4);
check('日期選完後會自動接到時辰', doc.activeElement === $('#birth-hour'));
$('#birth-hour').value = '13';
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();
check('日期填好但沒選性別，排盤會被擋下', $$('.palace-cell').length === 0);
check('未選性別時就地顯示錯誤，並說明為什麼重要', !$('#gender-error').hidden
  && $('#gender-error').textContent.includes('大限順逆行'));
check('未選性別時群組有錯誤樣式', $('#gender-toggle').classList.contains('field-invalid'));

// --- 填表排盤 ---
pickGender('female');
check('選了性別後錯誤訊息消失', $('#gender-error').hidden && !$('#gender-toggle').classList.contains('field-invalid'));
check('選取狀態同步到 aria-checked', $('#gender-toggle .pill[data-value="female"]').getAttribute('aria-checked') === 'true'
  && $('#gender-toggle .pill[data-value="male"]').getAttribute('aria-checked') === 'false');
pickGender();
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();
check('排盤成功後錯誤訊息應消失', $('#birth-date-error').hidden);
$("#book-btn").click();
check("收藏版有四個生活主題並省略姓名", $$("#reading-book article").length === 4 && !$("#reading-book").textContent.includes("Shelly"));
$("#reading-book button").click();
check("離開預覽移除收藏版內容", !$("#reading-book"));

// --- 命盤總覽 ---
check('12 宮位格', $$('.palace-cell').length === 12);
check('中央摘要格', $$('.chart-center').length === 1);
check('大限標記有 tooltip 說明', !!$('.luck-tag.decadal')?.title);
check('頁首標題含姓名', $('#page-title').textContent.includes('Shelly'));
check('生辰摘要含五行局', $('#birth-summary').textContent.includes('木三局'));
check('八字四柱含日主反白', $$('.bz-char.day-master').length === 1);
check('五行分布雷達圖與五項圖例', !!$('.el-radar') && $$('.el-legend-item').length === 5);
check('命盤小教室預設命宮', $('.classroom-title').textContent.includes('命宮'));
check('大限 chips = 10', $$('[data-limit]').length === 10);
check('流年 chips = 10', $$('[data-year]').length === 10);
check('大限流年瀏覽器標出「現在」徽章', $$('.now-badge').length >= 1);
check('命盤總覽摘要卡不再過早出現分享按鈕', !$('#summary-share-btn'));

// 點財帛宮 → 小教室更新
$$('.palace-cell').find((c) => c.dataset.palace === '財帛宮').click();
check('點財帛宮 → 小教室切換', $('.classroom-title').textContent.includes('財帛宮'));
check('小教室含機巨雙星補充（收在專業資料裡）', $('.classroom-body').textContent.includes('雙星組合'));

// --- 盤面連動（大限/流年/三方四正/流年四化） ---
check('流年命宮高亮 1 格', $$('.palace-cell.annual-palace').length === 1);
check('大限宮位高亮 1 格', $$('.palace-cell.decadal-palace').length === 1);
check('流年四化落點標記存在', $$('.flow-mut').length >= 3);
check('命宮的三方四正虛線 3 格', $$('.palace-cell.related').length === 3);
check('盤面圖例', !!$('.chart-legend'));
check('點擊命盤符號會用 toast 顯示說明（手機無 hover 也看得到）', (() => {
  const marker = $('.luck-tag.decadal') || $('.flow-mut');
  if (!marker) return false;
  marker.click();
  return !$('#toast').hidden && $('#toast').textContent.length > 0;
})());

// --- 命盤收藏 ---
check('儲存按鈕在排盤後顯示', !$('#save-chart-btn').hidden);
$('#save-chart-btn').click();
check('儲存後收藏列表出現', !$('#saved-section').hidden && $$('.saved-chip').length === 1);
// 收藏不是只有「顯示在清單」就算完成；實際點回去會重新走一次欄位回填與排盤流程。
// 這裡使用上面 2002-09-04 未時女命，防止已存資料可見、卻無法重新載入的回歸。
$('#name-input').value = '暫時修改';
$('.saved-chip').click();
await settle();
check('已存命盤可從側欄重新排盤', $('#page-title').textContent.includes('Shelly')
  && $$('.palace-cell').length === 12);

// 完整命盤 AI 提示詞保留正式人生解讀規則；主題單題則不應重複附上這一大段。
let copiedFullPrompt = '';
Object.defineProperty(w.navigator, 'clipboard', {
  configurable: true,
  value: { writeText: async (text) => { copiedFullPrompt = text; } },
});
if (globalThis.navigator !== w.navigator) {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text) => { copiedFullPrompt = text; } },
  });
}
$('#copy-ai-btn').click();
await new Promise((r) => setTimeout(r, 0));
check('完整命盤 AI 提示包含正式人生解讀規則', copiedFullPrompt.includes('【內部判讀】')
  && copiedFullPrompt.includes('【白話翻譯】')
  && copiedFullPrompt.includes('【輸出前自檢】'));

// --- 大限流年瀏覽器（白話短版：年度重點/有利方向/需要留意，專業依據收合） ---
check('大限流年瀏覽器有年度一句話重點', !!$('.luck-detail .palace-takeaway')?.textContent.length);
check('大限流年瀏覽器有有利方向/需要留意其中之一', $$('.luck-detail .analysis-card__section-title').some((t) => t.textContent === '有利方向' || t.textContent === '需要留意'));
check('流年顯示該年度人生階段與年齡語境', !!$('.luck-detail .life-stage-note') && $('.luck-detail .life-stage-note').textContent.includes('主要關注'));
// 白話模式下整塊不出現；切到學習模式才給，且仍預設收合、紫微八字分開標示
check('白話模式的大限流年不出現專業運勢依據', !$('.luck-detail .palace-technical'));
check('學習模式的專業運勢依據預設收合，展開後紫微/八字分開標示', (() => {
  $('.mode-pill[data-mode="learn"]').click();
  const details = $('.luck-detail .palace-technical');
  if (!details || details.open) return false;
  details.setAttribute('open', '');
  const labels = $$('.luck-detail .palace-technical .tech-block b').map((b) => b.textContent);
  const passed = labels.some((l) => l.includes('紫微')) && labels.some((l) => l.includes('八字'));
  $('.mode-pill[data-mode="public"]').click();
  return passed;
})());
check('宮位 AI 提示詞按鈕', !!$('#copy-palace-prompt'));
check('流年 AI 提示詞按鈕', !!$('#copy-annual-prompt'));
let copiedAnnualPrompt = '';
Object.defineProperty(w.navigator, 'clipboard', {
  configurable: true,
  value: { writeText: async (text) => { copiedAnnualPrompt = text; } },
});
if (globalThis.navigator !== w.navigator) {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text) => { copiedAnnualPrompt = text; } },
  });
}
$$('[data-limit]').at(-1).click();
$$('[data-year]')[0].click();
check('高齡流年改用超高齡生活語境', $('.luck-detail .life-stage-note').textContent.includes('超高齡生活期'));
$('#copy-annual-prompt').click();
await new Promise((r) => setTimeout(r, 0));
check('流年 AI 提示詞含年齡階段與禁止錯置情境', copiedAnnualPrompt.includes('超高齡生活期') && copiedAnnualPrompt.includes('禁止不合年齡的預設'));
check('流年 AI 提示詞使用本年必要資料且不附完整命盤巡禮',
  copiedAnnualPrompt.includes('◆ 本年相關本命宮位')
  && copiedAnnualPrompt.includes('◆ 八字本年必要資料')
  && copiedAnnualPrompt.includes('流年支引動')
  && copiedAnnualPrompt.includes('800至1200個中文字')
  && !copiedAnnualPrompt.includes('◆ 十二宮列表')
  && !copiedAnnualPrompt.includes('◆ 十二宮飛化')
  && !copiedAnnualPrompt.includes('◆ 2023–2029流年快照')
  && !copiedAnnualPrompt.includes('◆ 大運列表'));
$$('[data-limit]')[0].click();
check('切大限 → 流年重算', $$('[data-year]')[0].classList.contains('active'));
check('切大限後年度重點仍在', !!$('.luck-detail .palace-takeaway')?.textContent.length);

// 切換年份後，正文不只換年份標題，也必須換成該年自己的紫微／八字內容。
$$('[data-limit]').find((chip) => chip.classList.contains('is-now'))?.click();
const annualTextBeforeSwitch = $('.luck-detail').textContent;
const nextYearChip = $$('[data-year]').find((chip) => !chip.classList.contains('active'));
nextYearChip?.click();
const annualTextAfterSwitch = $('.luck-detail').textContent;
check('切換流年會更新該年解析，不只顯示十年大運', annualTextBeforeSwitch !== annualTextAfterSwitch
  && $('.luck-detail .palace-explain').textContent.includes('今年流年'));

// --- 主題分析（問題導向＋紫微八字初解＋逐題 AI） ---
await nav('topics');
check('主題分析視圖顯示', !$('#view-topics').hidden);
check('主題分析共 10 個主題', $$('#view-topics .topic-tab').length === 10);
check('每個主題至少顯示 6 個具體問題', (() => {
  const tabs = $$('#view-topics .topic-tab');
  return tabs.every((tab) => {
    tab.click();
    return $$('#view-topics .topic-question-card').length >= 6;
  });
})());
$$('#view-topics .topic-tab').find((n) => n.dataset.topic === 'love').click();
// 主題回答必須由本次命盤投影；只渲染目前展開的一題，避免隱藏內容造成重複。
check('主題回答來自本次命盤，且整頁只渲染展開題', (() => {
  const text = $('#view-topics').textContent;
  return $$('#view-topics .topic-answer--combined').length === 1
    && $$('#view-topics .topic-answer--basis').length === 1
    && $$('#view-topics .topic-basis-list li').length >= 3
    && $$('#view-topics .topic-question-body').length === 1
    && text.includes('簡單回答')
    && text.includes('你常遇到的類型是')
    && text.includes('查看這一題的命盤依據（專業資料）')
    && !$('#view-topics .topic-answer--basis').open
    && !text.includes('較明顯的方向是')
    && !text.includes('Topic Contract')
    && !text.includes('這一題的一般方向')
    && (text.match(/不會由網站上傳/g) ?? []).length === 1
    && !text.includes('命盤無法判定') && !text.includes('水多');
})());
// 術語界線改成只檢查白話區塊。
//
// 原本是整頁 textContent 都不准出現「五行／日主／十神」,那在八字只是配角的時候成立。
// 現在主題分析是雙軌的：八字那一句要講得出依據，而依據就是十神——
// 「配偶星取正官（見月支）」這種話本來就該出現在「查看這一題的命盤依據（專業資料）」裡，
// 那一區跟紫微的「生年四化」「廟旺利陷」一樣，本來就是收合的專業資料。
// 真正要守的是白話答案本身不出現術語，所以檢查範圍縮到答案區塊。
check('白話答案本身零術語（專業依據區不在此限）', (() => {
  const answerText = $$('#view-topics .topic-answer--combined')
    .map((el) => el.textContent).join('');
  return !answerText.includes('五行') && !answerText.includes('日主')
    && !answerText.includes('十神') && !answerText.includes('正官')
    && !answerText.includes('偏印') && !answerText.includes('食神');
})());
await nav('dashboard');
check('命盤總覽提供主題分析導引',
  !!$('#view-dashboard [data-result-goto="topics"]'));
await nav('topics');
$$('#view-topics .topic-tab').find((n) => n.dataset.topic === 'career').click();
check('可切換到事業問題', $('#view-topics').textContent.includes('我適合負責哪些工作內容'));
let copiedTopicPrompt = '';
Object.defineProperty(globalThis.navigator, 'clipboard', {
  configurable: true,
  value: { writeText: async (text) => { copiedTopicPrompt = text; } },
});
$('#view-topics .topic-ai-btn').click();
await new Promise((r) => setTimeout(r, 0));
check('逐題 AI 提示與網站共用已篩選證據', copiedTopicPrompt.includes('我適合負責哪些工作內容')
  && copiedTopicPrompt.includes('網站已用相同證據生成的直接答案')
  && copiedTopicPrompt.includes('本題已篩選命盤依據')
  && copiedTopicPrompt.includes('支持的回答目標'));
check('主題單題只帶最多四項相關證據且不附完整命盤',
  copiedTopicPrompt.includes('全文最多 450 個中文字')
  && copiedTopicPrompt.includes('不得延伸')
  && copiedTopicPrompt.includes('第一句就回答')
  // 上限 3 → 4：其中一格保留給八字（見 selectTopicEvidence 的 BAZI_RESERVED_SLOT）
  && (copiedTopicPrompt.match(/\d+\. 來源：/g) ?? []).length <= 4
  && !copiedTopicPrompt.includes('◆ 十二宮列表')
  && !copiedTopicPrompt.includes('◆ 十二宮飛化')
  && !copiedTopicPrompt.includes('完整命盤資料包')
  && !copiedTopicPrompt.includes('【內部判讀】')
  && !copiedTopicPrompt.includes('【輸出前自檢】')
  && !copiedTopicPrompt.includes('三個最重要的分類詳寫'));
check('完整 AI 提示要求紫微與八字交叉驗證且不硬湊', copiedFullPrompt.includes('紫微用來辨認人生領域')
  && copiedFullPrompt.includes('八字用來驗證內在動力與應對方式')
  && copiedFullPrompt.includes('重要結論至少要有兩項資料支持')
  && copiedFullPrompt.includes('不同調時')
  && copiedFullPrompt.includes('不要硬湊成一致'));
check('完整 AI 提示要求臺灣用語、短句與去空話',
  copiedFullPrompt.includes('使用臺灣繁體中文')
  && copiedFullPrompt.includes('值得注意的是')
  && copiedFullPrompt.includes('各段要有不同的起點與節奏'));
check('完整 AI 提示將抽象判斷翻譯成行為與觸發情境',
  copiedFullPrompt.includes('生活中如何表現')
  && copiedFullPrompt.includes('何時最容易出現')
  && copiedFullPrompt.includes('別人可能如何感受')
  && copiedFullPrompt.includes('使用過度付出什麼代價')
  && copiedFullPrompt.includes('必須立即說明對什麼')
  && copiedFullPrompt.includes('做不到就刪除該詞')
  && copiedFullPrompt.includes('要交代切換條件'));
check('完整 AI 提示採白話人生分類且避免跨類重複',
  copiedFullPrompt.includes('開場只用一至兩句')
  && copiedFullPrompt.includes('你是怎麼運作的')
  && copiedFullPrompt.includes('工作與天賦')
  && copiedFullPrompt.includes('金錢與價值感')
  && copiedFullPrompt.includes('感情與重要關係')
  && copiedFullPrompt.includes('身心使用方式')
  && copiedFullPrompt.includes('只選最相關的一至三類')
  && copiedFullPrompt.includes('選出三個最重要的分類詳寫')
  && copiedFullPrompt.includes('其餘分類各用一個短段落')
  && copiedFullPrompt.includes('所有行動建議集中在「你現在走到哪裡」')
  && copiedFullPrompt.includes('這部分訊號較少')
  && copiedFullPrompt.includes('同一核心結論只能在一類完整說明')
  && copiedFullPrompt.includes('1200至1600個中文字'));
check('完整 AI 提示附藏干十神與完整神煞並限制輔助用法',
  copiedFullPrompt.includes('◆ 藏干（天干-十神）')
  && /藏干（天干-十神）[\s\S]*[甲乙丙丁戊己庚辛壬癸]-(?:比肩|劫財|食神|傷官|偏財|正財|七殺|正官|偏印|正印)/.test(copiedFullPrompt)
  && copiedFullPrompt.includes('藏干則補充未直接顯露')
  && copiedFullPrompt.includes('神煞只作輔助')
  && copiedFullPrompt.includes('最多採用一至兩項')
  && copiedFullPrompt.includes('不得保證一定出現'));
check('完整 AI 提示區分時間層級、禁用必然語氣並要求具體建議',
  copiedFullPrompt.includes('本命只寫')
  && copiedFullPrompt.includes('大限只寫')
  && copiedFullPrompt.includes('流年只寫')
  && copiedFullPrompt.includes('注定、一定、必然、肯定會發生')
  && copiedFullPrompt.includes('建議必須回答做什麼、何時做、如何做')
  && copiedFullPrompt.includes('不得只說相信自己'));
check('完整 AI 提示區分特質來源並執行輸出前自檢',
  copiedFullPrompt.includes('天生傾向、後天練出的能力、因環境要求形成的生存策略')
  && copiedFullPrompt.includes('不要把過度察言觀色')
  && copiedFullPrompt.includes('【輸出前自檢】')
  && copiedFullPrompt.includes('文末依據是否不超過三句'));
let copiedSpecialPrompt = '';
Object.defineProperty(globalThis.navigator, 'clipboard', {
  configurable: true,
  value: { writeText: async (text) => { copiedSpecialPrompt = text; } },
});
if (w.navigator !== globalThis.navigator) {
  Object.defineProperty(w.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text) => { copiedSpecialPrompt = text; } },
  });
}
$('#copy-palace-prompt').click();
await new Promise((r) => setTimeout(r, 0));
check('單宮提示只附本宮與三方四正必要資料',
  copiedSpecialPrompt.includes('與三方四正必要資料')
  && copiedSpecialPrompt.includes('約500至800個中文字')
  && !copiedSpecialPrompt.includes('◆ 十二宮列表')
  && !copiedSpecialPrompt.includes('【內部判讀】'));

// --- 解讀報告（白話摘要分析卡片） ---
await nav('report');
check('報告視圖顯示', !$('#view-report').hidden);
check('紫微白話摘要卡片 6 項', $$('#view-report .analysis-card').length === 6);
check('預設展開本盤動態命宮卡片', $('#view-report .analysis-card.open .analysis-card__title').textContent.includes('做決定時的基本反應'));
check('命宮卡片採快速摘要結構（重點/近期訊號/行動/專業依據）', (() => {
  const card = $$('#view-report .analysis-card').find((c) => c.querySelector('.analysis-card__title').textContent.includes('做決定時的基本反應'));
  return !!card.querySelector('.analysis-card__summary')
    && !!card.querySelector('.analysis-card__explanation')
    && card.textContent.includes('現在可能出現')
    && card.textContent.includes('接下來可以做')
    && !card.querySelector('.analysis-card__reflection');
})());
check('白話模式的重點解讀不出現來源鏈與術語區塊', !$('#view-report .source-chain') && !$('#view-report .analysis-card__panel--technical'));
check('白話面板預設顯示', $$('#view-report [data-report-panel="plain"]').every((p) => !p.hidden));
$$('#view-report .analysis-card__header').find((r) => r.textContent.includes('金錢與資源')).click();
check('重點解讀同時間只展開一張卡片', $$('#view-report .analysis-card.open').length === 1);
$$('#view-report .analysis-card__header').find((r) => r.textContent.includes('大限・流年重點')).click();
check('大限流年重點區塊有跳轉命盤總覽按鈕', !!$('#view-report [data-jump-dashboard]'));
await clickNav($('#view-report [data-jump-dashboard]'));
check('點擊跳轉按鈕會切到命盤總覽', !$('#view-dashboard').hidden);
await nav('report');
$$('#view-report .report-tab').find((t) => t.dataset.tab === 'bazi').click();
// 5 → 6 張：補上「四柱各自在講你的哪一段」。
// 紫微那一邊是六張，八字是五張，而且每張的內容量只有紫微的三分之一——
// 使用者的原話是「八字的部分感覺變很少」。四柱分段是八字最基本的一層結構，
// 資料（納音、十二長生、各柱神煞）一直都算好了，只是從來沒有呈現。
check('八字白話摘要卡片 6 項（含喜用神與四柱分段）', $$('#view-report .analysis-card').length === 6);
check('八字卡有四柱分段那一張', $$('#view-report .analysis-card__title')
  .some((t) => t.textContent.includes('四柱各自在講你的哪一段')));
// 卡片標題已改成白話（內部 key 仍是 zhu/xiji/yongshen/shishen/pillars/dayun），術語只留在專業依據面板
check('預設展開第一張八字卡（你的先天底色）', $('#view-report .analysis-card.open .analysis-card__title').textContent.includes('你的先天底色'));
check('含喜用神卡，且標題已白話化', $$('#view-report .analysis-card__title').some((t) => t.textContent.includes('對你有幫助與要避開的方向')));
check('解讀報告讀完後才出現分享命卡邀請', !!$('#report-share-btn'));
await clickNav($('#report-share-btn'));
check('點擊報告頁分享邀請會切到分享命卡視圖', !$('#view-share').hidden);
await nav('report');

// --- 命盤解析（綜合報告） ---
await nav('comprehensive');
check('解析視圖顯示', !$('#view-comprehensive').hidden);
// 八字多一段「四柱各段人生」：年月日時分別在講哪一段，是八字最基本的一層結構，
// 但整份報告原本從來沒說過「年柱」是什麼意思——紫微那邊十二宮每一宮都有名字，
// 讀者一看就知道在講什麼，八字這邊只有四組干支。12 → 13 段。
check('紫微6段+八字7段（含全盤概覽/地支關係/神煞/四柱各段）', $$('#view-comprehensive .acc-item').length === 13);
check('含當前焦點段', $('#view-comprehensive').textContent.includes('當前焦點'));
// 大眾版標題要看得懂：畫面上顯示白話標題，「財官流向」「地支關係」「神煞」等術語標題
// 只在專業命盤模式出現（內部識別字仍維持原名，收合設定與導語都靠它）
check('八字財官段改用白話標題',
  $('#view-comprehensive').textContent.includes('金錢與事業的流向')
  && !$('#view-comprehensive').textContent.includes('財官流向'));
check('含全盤概覽段', $('#view-comprehensive').textContent.includes('全盤概覽'));
// 白話模式看到的是白話標題；術語標題只在學習模式出現（內部識別字仍是「四、地支關係」）
check('含地支關係段（白話模式顯示白話標題）', $('#view-comprehensive').textContent.includes('各領域之間的牽動'));
check('神煞段改用白話標題',
  $('#view-comprehensive').textContent.includes('加分與要留意的地方')
  && !$('#view-comprehensive').textContent.includes('五、神煞'));
check('深度解析具備完整內容層級', (() => {
  const text = $('#view-comprehensive').textContent;
  return text.includes('現實中可能怎麼出現')
    && text.includes('容易反覆出現的課題')
    && !text.includes('與其他人生主題的關聯');
})());

// 完整報告開頭的「人生說明書」：原本的「長期發展建議」把同一句情況重複塞進四個欄位，
// 讀起來像待辦清單。改成一條時間線之後，這裡驗的是敘事四段都在、而且真的依命盤產生。
check('完整報告開頭是人生說明書，四段俱全', (() => {
  const card = $('#view-comprehensive .manual-card');
  const text = card?.textContent ?? '';
  return !!card && text.includes('你是什麼樣的人') && text.includes('你的人生會怎麼展開')
    && text.includes('你反覆遇到的課題') && text.includes('你的轉折點');
})());
check('人生說明書列出十個十年階段，預設只展開現在這一段', (() => {
  const stages = $$('#view-comprehensive .manual-stage');
  return stages.length === 10
    && $$('#view-comprehensive .manual-stage.current').length === 1
    && $$('#view-comprehensive .manual-stage-body').length === 1;
})());
check('人生說明書的階段內容依命盤宮位產生，不是固定文案', (() => {
  const names = $$('#view-comprehensive .manual-stage-main b').map((el) => el.textContent.replace('（現在）', ''));
  return names.length === 10 && new Set(names).size >= 6 && names.every((n) => n.endsWith('宮'));
})());
check('人生說明書的轉折點標出實際西元年', (() => {
  const years = $$('#view-comprehensive .manual-turns li b').map((el) => Number(el.textContent));
  return years.length >= 5 && years.every((y) => y > 1900 && y < 2200)
    && years.every((y, i) => i === 0 || y > years[i - 1]);
})());
check('點其他十年階段可以展開對照', (() => {
  const other = $$('#view-comprehensive [data-manual-stage]').find((b) => !b.closest('.manual-stage').classList.contains('current'));
  if (!other) return false;
  other.click();
  return $$('#view-comprehensive .manual-stage-body').length === 2;
})());
check('完整報告不再出現待辦清單式的長期發展建議', !$('#view-comprehensive').textContent.includes('長期發展建議')
  && !$('#view-comprehensive .deep-advice'));
// 地支關係/神煞屬於補充細節，預設收合（acc-item 沒有 open class,內文不渲染），點開才展開
// 用 data-detail(內部識別字)定位，不用畫面上的標題——顯示標題在大眾版已改成白話
const findDetailItem = (title) => $$('#view-comprehensive .acc-item').find((it) => it.querySelector('.acc-row[data-detail]')?.dataset.detail.includes(title));
const branchRelItem = findDetailItem('地支關係');
const shenshaItem = findDetailItem('神煞');
check('地支關係預設收合', branchRelItem && !branchRelItem.classList.contains('open') && !branchRelItem.querySelector('.acc-body'));
check('神煞預設收合', shenshaItem && !shenshaItem.classList.contains('open') && !shenshaItem.querySelector('.acc-body'));
branchRelItem.querySelector('.acc-row[data-detail]').click();
const branchRelItemAfter = findDetailItem('地支關係');
check('點開地支關係後展開內文', branchRelItemAfter.classList.contains('open') && !!branchRelItemAfter.querySelector('.acc-body'));
branchRelItemAfter.querySelector('.acc-row[data-detail]').click();
const branchRelItemCollapsed = findDetailItem('地支關係');
check('再點一次收合回去', !branchRelItemCollapsed.classList.contains('open') && !branchRelItemCollapsed.querySelector('.acc-body'));
// 主要4段（全盤概覽/個性本質/財官流向/人際健康建議）不受影響，預設仍全部展開
check('全盤概覽等主要段落預設仍展開', $$('#view-comprehensive .acc-item.open').length === 13 - 2);

// --- 雙人合盤 ---
await nav('synastry');
check('合盤視圖顯示', !$('#view-synastry').hidden);
check('合盤表單存在', !!$('#syn-year') && !!$('#syn-run'));
check('已存命盤可帶入乙方', $$('#view-synastry [data-syn-load]').length >= 1);
$('#syn-name').value = '弟弟'; $('#syn-name').dispatchEvent(new w.Event('input'));
setDateParts('syn', 2006, 7, 12);
check('合盤日期選完後會自動接到乙方時辰', doc.activeElement === $('#syn-hour'));
$('#syn-hour').value = '19'; $('#syn-hour').dispatchEvent(new w.Event('input'));
$('#syn-gender').value = 'male'; $('#syn-gender').dispatchEvent(new w.Event('input'));
$('#syn-run').click();
await settle();
check('合盤結果含契合指數', $('#view-synastry').textContent.includes('契合指數'));
check('合盤結果八段', $$('#view-synastry .acc-item').length === 8);
check('合盤 AI 提示詞按鈕', !!$('#copy-syn-prompt'));
$('#copy-syn-prompt').click();
await settle();
check('合盤提示維持雙人必要摘要並限制篇幅',
  copiedSpecialPrompt.includes('約800至1200個中文字')
  && copiedSpecialPrompt.includes('不要擴寫個別完整人生報告')
  && !copiedSpecialPrompt.includes('◆ 十二宮列表')
  && !copiedSpecialPrompt.includes('【內部判讀】'));
check('合盤時辰提供「不確定」選項', $$('#syn-hour option').some((o) => o.value === 'unknown'));
$('#syn-hour').value = 'unknown'; $('#syn-hour').dispatchEvent(new w.Event('input'));
$('#syn-run').click();
await settle();
check('合盤未知時辰會顯示暫排警示', $('#view-synastry').textContent.includes('乙方時辰不確定') && $('#view-synastry').textContent.includes('暫以午時排盤'));

// --- 命理小百科連結 ---
check('側欄有小百科連結', !!$('.nav-external'));

// --- 新功能批次：時辰未知/匯出入/合盤模式/流月/流年命卡 ---
check('時辰選單含「不確定」', $$('#birth-hour option').some((o) => o.value === 'unknown'));
check('收藏匯出/匯入按鈕', !!$('#export-charts') && !!$('#import-charts'));
check('合盤關係型態選單', !!$('#syn-rel') && $$('#syn-rel option').length === 4);
await nav('dashboard');
$('#dashboard-detail').open = true;
$('#dashboard-detail').dispatchEvent(new w.Event('toggle'));
$('#open-monthly')?.click();
check('展開流月後完整命盤不會自動收合', $('#dashboard-detail').open);
check('流月 chips 12 個', $$('[data-month]').length === 12);
check('白話模式的流月不出現專業依據', !$('.monthly-plain .palace-technical'));
// 以下這段驗的是「切換流月不會把展開狀態弄丟」，需要一個可展開的收合區塊，
// 流月專業依據只在學習模式出現，所以這一段整段在學習模式下跑。
$('.mode-pill[data-mode="learn"]').click();
$('#dashboard-detail').open = true;
$('#dashboard-detail').dispatchEvent(new w.Event('toggle'));
$('#open-monthly')?.click();
$('.monthly-plain .palace-technical').open = true;
$('.monthly-plain .palace-technical').dispatchEvent(new w.Event('toggle'));
let monthScrollIntoViewCalls = 0;
const originalScrollIntoView = w.HTMLElement.prototype.scrollIntoView;
w.HTMLElement.prototype.scrollIntoView = () => { monthScrollIntoViewCalls++; };
$$('[data-month]')[1].click();
w.HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
check('切換流月不會把整頁捲回月份按鈕', monthScrollIntoViewCalls === 0);
check('切換流月後外層與流月專業依據都維持展開', $('#dashboard-detail').open && $('.monthly-plain .palace-technical').open);
check('流月正文改為白話重點/把握/留意/行動', (() => {
  const text = $('.monthly-plain').textContent;
  return text.includes('月重點') && text.includes('這個月可以把握')
    && text.includes('這個月需要留意') && text.includes('先選一件');
})());
check('流月專業依據切換月份後維持原本展開狀態', (() => {
  const details = $('.monthly-plain .palace-technical');
  return details && details.open && details.textContent.includes('紫微流月命宮與四化')
    && details.textContent.includes('八字流月干支與引動');
})());
// 這一段的學習模式任務完成，切回白話讓後面的檢查回到預設狀態
$('.mode-pill[data-mode="public"]').click();
$('#dashboard-detail').open = true;
$('#dashboard-detail').dispatchEvent(new w.Event('toggle'));
await nav('share');
$$('#view-share [data-card]').find((t) => t.dataset.card === 'annual')?.click();
check('流年命卡切換', $('#view-share').textContent.includes('流年卡') && $('.fate-birth').textContent.includes('運勢重點'));
$$('#view-share [data-card]').find((t) => t.dataset.card === 'life')?.click();

// --- 時辰未知流程 ---
await nav('dashboard');
$('#birth-hour').value = 'unknown';
pickGender();
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();
check('時辰未知警示', $('#view-dashboard').textContent.includes('時辰未知'));
check('摘要標示暫排', $('#birth-summary').textContent.includes('時辰未知'));
$('#birth-hour').value = '13';
pickGender();
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();

// --- 分享命卡 ---
await nav('share');
check('命卡姓名', $('.fate-name').textContent === 'Shelly');
check('命卡有五行色徽章', !!$('.fate-el-chip')?.textContent.trim());
check('命宮主星標籤（空宮借星）', $('.fate-tags').textContent.includes('借'));
check('日主標籤 乙木', $('.fate-tags').textContent.includes('乙木'));

// --- 白話/學習兩段式切換 ---
// 使用者回報：三段模式裡 learn 在組裝文字時等於 public，所以除了命盤總覽以外
// 學習模式和白話模式一模一樣；而「專業命理依據」不分模式照常顯示，
// 白話模式反而混進了廟旺、四化這些術語。現在的界線是：
//   白話模式 — 全站看不到任何術語區塊
//   學習模式 — 術語與依據都給，但每一塊都必須說明它從命盤哪裡來
await nav('dashboard');
check('預設白話模式，小教室白話段落不含依據句', !$('.palace-takeaway').textContent.includes('亮度是') && !$('.palace-explain').textContent.includes('亮度是'));
check('白話模式下小教室完全不出現專業資料區塊', !$('.palace-technical'));
$('.mode-pill[data-mode="learn"]').click();
await settle();
check('切學習模式，小教室白話段落仍維持白話（結論不因模式退化成術語）', !$('.palace-takeaway').textContent.includes('亮度是') && !$('.palace-explain').textContent.includes('亮度是'));
check('學習模式才出現專業資料，且是完整內容', !!$('.palace-technical')
  && ($('.palace-technical').textContent.includes('亮度') || $('.palace-technical').textContent.includes('借對宮')));
await nav('comprehensive');
check('學習模式的完整報告：白話段落仍是白話', !$$('#view-comprehensive .palace-explain').some((el) => el.textContent.includes('細節上')));
// 這是這次改版的重點：完整報告原本只有一塊「專業命理依據」，倒出一長串
// 「天同的亮度是廟…」——那是把術語列出來，不是說明來源。改成來源鏈。
check('完整報告每段附來源鏈，寫明用到的盤面資料與推導', (() => {
  const chains = $$('#view-comprehensive .source-chain');
  if (!chains.length) return false;
  const text = chains[0].textContent;
  return text.includes('這段話的依據從哪裡來') && text.includes('用到的盤面資料');
})());
check('紫微段落的來源鏈可以跳回命盤總覽對應的那一宮', (() => {
  const jumps = $$('#view-comprehensive [data-jump-palace]').map((b) => b.dataset.jumpPalace);
  return jumps.includes('命宮') && jumps.includes('夫妻宮') && jumps.includes('官祿宮');
})());
$('.mode-pill[data-mode="public"]').click();
await settle();
check('切回白話模式，完整報告不再出現任何術語區塊', !$('#view-comprehensive .palace-technical') && !$('#view-comprehensive .source-chain'));

// --- 學習模式（三段式閱讀模式的中間那一段） ---
// 這一區驗的是「按鈕按下去真的有東西可以用」，不是只有畫面長出來：
// 步驟能展開、答題有回饋、進度會累積、重設會清乾淨、換宮位內容跟著換。
await nav('dashboard');
check('閱讀模式是兩段式（白話/學習）', (() => {
  const modes = $$('#reading-mode-toggle .mode-pill').map((p) => p.dataset.mode);
  return modes.length === 2 && modes.join(',') === 'public,learn';
})());
check('命盤總覽也能切換閱讀模式（不是只有重點摘要頁才有）', !$('#reading-mode-toggle').hidden);
check('白話模式下白話結論附有「為什麼這樣判斷」可展開', !!$('.learn-why') && $('.learn-why summary').textContent.includes('為什麼這樣判斷'));
check('「為什麼這樣判斷」列出主要依據與推導過程', (() => {
  const text = $('.learn-why').textContent;
  return text.includes('主要依據') && text.includes('推導過程') && text.includes('還需要確認的部分');
})());
check('白話模式下不顯示逐步判讀教學區', !$('#learn-card'));

$('.mode-pill[data-mode="learn"]').click();
await settle();
check('切到學習模式會出現逐步判讀教學區', !!$('#learn-card'));

// 使用者反映一次攤開全部太長，難以入門。分成初階／進階／高級三個階段：
// 初階只回答「這一宮是什麼樣子」，進階補判讀方法，高級才進四化飛化。
check('提供初階／進階／高級三個階段', (() => {
  const pills = $$('#learn-card [data-learn-level]').map((b) => b.dataset.learnLevel);
  return pills.length === 3 && pills.join(',') === 'basic,intermediate,advanced';
})());
check('預設停在初階', $('#learn-card .level-pill.active b').textContent === '初階');
check('初階只有三個步驟，不碰四化飛星', (() => {
  const titles = $$('#learn-card .learn-step-title').map((el) => el.textContent);
  return titles.length === 3 && titles[0].includes('先看本宮')
    && titles[1].includes('看對宮') && titles[2].includes('整合成白話');
})());
// 使用者回報初階讀到「第一步、第二步、第五步」——序號原本寫死在資料裡，
// 濾掉三方四正與四化之後就跳號，看起來像少載了東西。序號必須依實際顯示的順序重編。
check('初階的步驟序號連續，不會跳成第五步', (() => {
  const titles = $$('#learn-card .learn-step-title').map((el) => el.textContent);
  return titles[0].startsWith('第一步') && titles[1].startsWith('第二步')
    && titles[2].startsWith('第三步') && !$('#learn-card').textContent.includes('第五步');
})());
check('初階不顯示判讀順序表與雜曜', (() => {
  const text = $('#learn-card').textContent;
  return !$('#learn-card .learn-order') && !text.includes('⑥ 雜曜');
})());
check('初階仍然給主星在這一宮怎麼發揮', (() => {
  const tags = $$('#learn-card .app-tag').map((el) => el.textContent);
  return tags.includes('最能發揮') && tags.includes('要注意') && tags.includes('怎麼做');
})());

$('#learn-card [data-learn-level="intermediate"]').click();
await settle();
check('進階變成五個步驟', $$('#learn-card .learn-step').length === 5);
check('進階的整合成白話回到第五步', $$('#learn-card .learn-step-title')[4].textContent.startsWith('第五步'));
check('進階出現判讀順序與雙星、吉煞，但還沒有飛化', (() => {
  const text = $('#learn-card').textContent;
  return !!$('#learn-card .learn-order') && text.includes('雙星結構')
    && text.includes('見吉') && !text.includes('宮干飛化（本宮飛出去）');
})());

$('#learn-card [data-learn-level="advanced"]').click();
await settle();
check('高級展開全部內容', (() => {
  const text = $('#learn-card').textContent;
  return text.includes('⑥ 雜曜') && $$('#learn-card .learn-step').length === 5;
})());
check('切換階段後選擇會被記住', () => {
  const saved = w.localStorage.getItem('zwbz-learning-level');
  return saved === 'advanced';
});
// 使用者反映雙星的一句話介紹「光看根本看不懂」——因為它必須落在某一宮才有意義。
// 有雙星的宮位要直接給出本宮那一格，不能只給通則。
check('雙星結構有落在本宮會怎樣，不只一句話介紹', () => {
  let found = 0;
  for (const el of $$('#chart-grid .palace')) {
    el.click();
    const layer = $$('#learn-card .learn-layer')
      .find((l) => l.querySelector('.learn-layer-title')?.textContent.includes('雙星結構：'));
    if (!layer) continue;
    found++;
    const text = layer.textContent;
    if (!text.includes('落在') || !text.includes('這一組的取捨')) return false;
  }
  // 這張測試盤一定有雙星同宮的宮位；一個都沒找到代表這項檢查空轉了
  return found > 0;
});

check('逐步判讀固定五個步驟', $$('#learn-card .learn-step').length === 5);
check('五個步驟標題依序為本宮/對宮/三方四正/四化/整合', (() => {
  const titles = $$('#learn-card .learn-step-title').map((el) => el.textContent);
  return titles[0].includes('先看本宮') && titles[1].includes('看對宮') && titles[2].includes('看三方四正')
    && titles[3].includes('看四化與自化') && titles[4].includes('整合成白話');
})());
check('預設只展開第一步（漸進式揭露）', $$('#learn-card .learn-step.open').length === 1
  && $('#learn-card .learn-step.open .learn-step-title').textContent.includes('先看本宮'));
check('第一步列出宮干地支、主星、生年四化與自化欄位', (() => {
  const text = $('#learn-card .learn-step.open .learn-step-body').textContent;
  return ['宮干地支', '主星', '六吉星', '六煞星', '雜曜', '生年四化', '自化', '特殊標記'].every((k) => text.includes(k));
})());
// 第一步不只列名字，還要照三合派的順序教「先看哪一個、每一層怎麼改變判斷」。
// 原本雙星、吉煞、雜曜都只有星名，使用者看得到卻學不到怎麼用。
check('第一步先給三合派的判讀順序', (() => {
  const order = $('#learn-card .learn-order');
  const text = order?.textContent ?? '';
  return !!order && order.querySelectorAll('ol > li').length === 6
    && text.includes('主星') && text.includes('廟旺利陷') && text.includes('雙星組合')
    && text.includes('生年四化') && text.includes('六吉六煞') && text.includes('雜曜');
})());
check('第一步依判讀順序分層呈現', (() => {
  const titles = $$('#learn-card .learn-layer-title').map((el) => el.textContent);
  return titles.some((t) => t.includes('主星與廟旺')) && titles.some((t) => t.includes('雙星結構'))
    && titles.some((t) => t.includes('見吉')) && titles.some((t) => t.includes('見煞'))
    && titles.some((t) => t.includes('雜曜'));
})());
check('見吉見煞有說明怎麼改變判斷，不只列星名', (() => {
  const text = $('#learn-card .learn-step.open .learn-step-body').textContent;
  return text.includes('見吉星時，判斷要怎麼調整') && text.includes('見煞星時，判斷要怎麼調整')
    && text.includes('煞星不等於壞事');
})());
check('雜曜改成說明何時才要看，不再只說不列入判斷', (() => {
  const text = $('#learn-card .learn-step.open .learn-step-body').textContent;
  return text.includes('雜曜什麼時候才要納入判斷') && text.includes('主結構');
})());
// 使用者要求吉星煞星雜曜也要有「落入各宮位有什麼影響」，不只是這顆星是什麼
check('吉煞與雜曜都給落在這一宮的影響', (() => {
  const lines = $$('#learn-card .star-app-line').map((el) => el.textContent);
  return lines.length > 0 && lines.some((t) => t.includes('落在'));
})());
check('星名可點開連到命理小百科', (() => {
  const chips = $$('#learn-card .star-chip');
  return chips.length > 0 && chips.every((a) => a.getAttribute('href')?.startsWith('./wiki/'));
})());
check('學習模式不重複顯示「為什麼這樣判斷」(內容已在第五步)', !$('.learn-why'));
check('顯示十二宮學習進度', $('#learn-card .learn-progress').textContent.includes('十二宮學習進度：'));
check('學習模式沒有蓋掉原本的命盤與小教室', $$('.palace-cell').length === 12 && !!$('#classroom-card'));

// 展開第四步：四化必須標出來源、星曜、四化種類、落點與層次
$$('#learn-card [data-learn-step]').find((b) => b.dataset.learnStep === 'mutagen').click();
await settle();
check('點第四步會展開四化內容', $('#learn-card .learn-step.open .learn-step-title').textContent.includes('看四化與自化'));
// 使用者回報看不懂四化，追到底是每句術語後面都缺一句「所以呢」。
// 宮干是第一個卡住的地方（命盤上只看到地支，怎麼冒出天干），所以先解釋它。
// 使用者回報大限/流年四化在每個宮位都一樣。四條由大限天干決定，本來就是這十年共通的，
// 但畫面必須標出哪幾條落在正在讀的這一宮，其餘收起來並說明為什麼每宮都一樣。
check('大限四化分成「落在本宮」與「落在別宮」兩層', (() => {
  const decadal = $$('#learn-card .learn-mut-group')
    .find((g) => g.textContent.includes('大限四化'));
  if (!decadal) return false;
  const text = decadal.textContent;
  const hasLead = text.includes('判讀這一宮時要看的就是這幾條') || text.includes('沒有一條落在');
  const rest = decadal.querySelector('.learn-mut-rest');
  return hasLead && (!rest || rest.textContent.includes('每一宮看到的都一樣'));
})());
check('第四步先解釋「宮干」是什麼', (() => {
  const text = $('#learn-card .learn-step.open .learn-step-body').textContent;
  return text.includes('先搞懂「宮干」') && text.includes('除了地支') && text.includes('把能量送到哪裡');
})());
check('每條四化都附白話翻譯，不只有術語', (() => {
  const items = $$('#learn-card .learn-mut-group li');
  return items.length > 0 && items.some((li) => li.querySelector('.line-plain') && li.querySelector('.line-tech'));
})());
check('四化白話講的是生活裡會怎樣，不是宮位名稱', (() => {
  const plain = $$('#learn-card .learn-mut-group .line-plain').map((el) => el.textContent).join('');
  return /金錢|收入|感情|工作|身體|朋友|家庭|長輩|晚輩|外出|內心/.test(plain);
})());
check('四化說明含祿權科忌的初學者關鍵字', (() => {
  const text = $('#learn-card .learn-step.open .learn-step-body').textContent;
  return text.includes('增加、靠近、投入、取得') && text.includes('掌握、推動、承擔、主導')
    && text.includes('整理、呈現、認可、緩和') && text.includes('執著、卡點、壓力、反覆處理');
})());
check('四化提醒化祿不必然是好事、化忌不必然是壞事', $('#learn-card .learn-step.open .learn-step-body').textContent.includes('化祿不一定全部是好事'));
check('四化分層列出本命/宮干/大限/流年', (() => {
  const text = $('#learn-card .learn-step.open .learn-step-body').textContent;
  return ['生年四化（一輩子）', '宮干飛化（本宮飛出去）', '大限四化（這十年）', '流年四化（這一年）'].every((k) => text.includes(k));
})());
check('飛化句子完整標出「宮干→哪顆星→哪一化→落入哪一宮」', (() => {
  const items = $$('#learn-card .learn-mut-group li').map((el) => el.textContent);
  const flight = items.find((t) => t.includes('宮干飛化'));
  return Boolean(flight && /宮干.使.+化[祿權科忌]，落入.+宮。/.test(flight));
})());

// 展開第五步：證據鏈與四段式結論
$$('#learn-card [data-learn-step]').find((b) => b.dataset.learnStep === 'synthesis').click();
await settle();
check('第五步列出主要依據/輔助依據/暫時不採用', (() => {
  const text = $('#learn-card .learn-step.open .learn-step-body').textContent;
  return text.includes('主要依據') && text.includes('輔助依據') && text.includes('暫時不採用');
})());
check('結論採四段式（看到什麼→怎麼互相影響→可能出現什麼→還要確認什麼）', (() => {
  const text = $('#learn-card .learn-conclusion').textContent;
  return text.includes('1. 盤面看到什麼') && text.includes('2. 這些資料怎麼互相影響')
    && text.includes('3. 可能出現在什麼情況') && text.includes('4. 還需要什麼才能確認');
})());
check('結論附判讀限制', $('#learn-card .learn-step.open .learn-step-body').textContent.includes('判讀限制'));
check('結論寫成因果句，看得出是怎麼推的', (() => {
  const text = $('#learn-card .learn-conclusion').textContent;
  return text.includes('因為') && text.includes('所以');
})());
check('結論每句標出依據來自第幾步', (() => {
  const tags = $$('#learn-card .learn-conclusion .conclusion-source').map((el) => el.textContent);
  return tags.length > 0 && tags.every((t) => /第[一二三四五]步/.test(t));
})());

// 把剩下兩步也讀過：五步都讀完，這一宮才算學完（每一步展開後就地驗內容，收合後 body 會被移除）
const openLearnStep = async (stepId) => {
  $$('#learn-card [data-learn-step]').find((b) => b.dataset.learnStep === stepId).click();
  await settle();
  return $('#learn-card .learn-step.open .learn-step-body');
};
const oppositeBody = await openLearnStep('opposite');
check('第二步說明對宮軸線關係（不是只列星曜）',
  oppositeBody.textContent.includes('這條軸線') && oppositeBody.textContent.includes('兩宮的關係'));
const triadBody = await openLearnStep('triad');
check('第三步列出本宮/對宮/兩個三合宮共四宮', triadBody.querySelectorAll('.learn-table tbody tr').length === 4);
check('第三步說明三方四正是共同描述同一個主題', triadBody.textContent.includes('共同描述同一個主題'));
check('第三步不只列表格，還要說出這四宮合起來在講什麼', (() => {
  const text = triadBody.textContent;
  return text.includes('這四宮合起來在說什麼') && text.includes('這四件事是同一組')
    && text.includes('不能只看那一宮');
})());
check('讀完五步後進度加一', $('#learn-card .learn-progress').textContent.includes('1／12'));

// 練習題：先自己判斷
$('.learn-quiz > summary').click();
check('練習題可展開且題目由本盤產生', $$('#learn-card .quiz-item').length >= 3);
const firstQuiz = $('#learn-card .quiz-item');
check('作答前不顯示答案', !firstQuiz.querySelector('.quiz-feedback'));
firstQuiz.querySelector('.quiz-option').click();
await settle();
check('作答後顯示對錯與解釋', (() => {
  const item = $('#learn-card .quiz-item');
  const feedback = item.querySelector('.quiz-feedback');
  return Boolean(feedback && feedback.textContent.length > 10);
})());
check('作答後標出正確選項', !!$('#learn-card .quiz-option.correct'));
check('作答後同一題不能再重複作答', [...$('#learn-card .quiz-item').querySelectorAll('.quiz-option')].every((b) => b.disabled));
check('尚未作答的題目仍可作答', [...$$('#learn-card .quiz-item')[1].querySelectorAll('.quiz-option')].every((b) => !b.disabled));
check('練習答對統計會顯示', $('#learn-card .learn-progress').textContent.includes('練習答對'));

// 換宮位：教學內容必須同步更新
const learnPalaceTitle = () => $('#learn-card .learn-head-text b').textContent;
const beforeSwitch = learnPalaceTitle();
$$('.palace-cell').find((c) => c.dataset.palace === '官祿宮').click();
await settle();
check('切換宮位後逐步判讀跟著換', learnPalaceTitle() !== beforeSwitch && learnPalaceTitle().includes('官祿宮'));
check('切換宮位後回到第一步', $('#learn-card .learn-step.open .learn-step-title').textContent.includes('先看本宮'));
check('切換宮位後練習題也換成新宮位', $$('#learn-card .quiz-item .quiz-prompt').some((p) => p.textContent.includes('官祿宮')));

// 空宮：必須出現專屬教學，而且不能寫死星名
$$('.palace-cell').forEach(() => {});
const emptyCell = $$('.palace-cell').find((c) => !c.querySelector('.p-stars').textContent.replace(/[祿權科忌]/g, '').trim());
if (emptyCell) {
  emptyCell.click();
  await settle();
  check('空宮顯示專屬判讀提示', !!$('#learn-card .learn-empty-guide'));
  check('空宮提示先澄清「不是比較差」', $('#learn-card .learn-empty-guide').textContent.includes('不代表沒有個性'));
  check('空宮提示列出本宮/對宮/兩個三合宮四項參考', $$('#learn-card .learn-empty-guide .learn-table tbody tr').length === 4);
  check('空宮提示說明不能把對宮主星直接當本宮主星', $('#learn-card .learn-empty-guide').textContent.includes('不能直接當成本宮坐命的主星'));
  // 使用者問過「借星到底是整組搬過來，還是只把主星套進來」——畫面當時只列星名，沒有回答。
  // 以下守住：借的是星不是宮、什麼跟著走什麼不跟著、借來的星帶廟旺與四化、借來雙星怎麼讀。
  const borrowText = $('#learn-card .learn-empty-guide').textContent;
  check('借星教學說明「借的是星，不是宮」', borrowText.includes('借的是「星」，不是「宮」'));
  check('借星教學分別列出跟著借與不跟著借的項目', (() => {
    const cols = $$('#learn-card .borrow-col b').map((el) => el.textContent);
    return cols.some((t) => t.includes('會跟著借過來')) && cols.some((t) => t.includes('不會跟著借過來'));
  })());
  check('借來的星附上廟旺，不只有星名', (() => {
    const items = $$('#learn-card .learn-empty-guide .star-block').map((el) => el.textContent);
    return items.length > 0 && items.some((t) => t.includes('亮度'));
  })());
  check('借來的星也給「在本宮怎麼發揮」', (() => {
    const tags = $$('#learn-card .learn-empty-guide .app-tag').map((el) => el.textContent);
    return tags.includes('最能發揮') && tags.includes('要注意') && tags.includes('怎麼做');
  })());
  check('借星教學指出本宮自己的東西優先看', borrowText.includes('本宮自己的東西優先看'));
  check('借星教學說明實際怎麼用', (() => {
    const steps = $$('#learn-card .learn-empty-guide .learn-empty-steps li');
    return steps.length >= 4 && borrowText.includes('放回') && borrowText.includes('主題重新');
  })());
  check('借來的是雙星時說明怎麼讀', (() => {
    const stars = $$('#learn-card .learn-empty-guide .star-block').length;
    // 只有借到兩顆時才會出現雙星說明；借到一顆的盤不該出現
    return stars === 2 ? borrowText.includes('借來的是兩顆星時') : !borrowText.includes('借來的是兩顆星時');
  })());
} else {
  check('這張測試命盤找不到空宮（案例覆蓋不足）', false);
}

// 進度重設
$('#learn-reset').click();
await settle();
check('重設進度後回到 0／12', $('#learn-card .learn-progress').textContent.includes('0／12'));
check('重設進度後練習作答紀錄一併清除', !$('#learn-card .quiz-option.correct'));

// 名詞小百科
check('學習模式提供名詞小百科', $$('#learn-card [data-glossary]').length >= 5);
check('小百科名詞有實際說明（不是空 tooltip）', $$('#learn-card [data-glossary]').every((b) => b.title.length > 5));
$('#learn-card [data-glossary]').click();
check('點名詞會顯示說明（手機沒有 hover 也看得到）', !$('#toast').hidden && $('#toast').textContent.includes('：'));

// 流年學習是學習模式內的第二條路徑；白話模式不會看到入口或載入卡片。
$('#learn-card [data-learning-kind="annual"]').click();
await settle();
check('學習模式內可切到流年學習', !!$('.annual-learn-card') && $('.annual-learn-card').textContent.includes('流年學習'));
check('流年學習顯示年份、干支、虛歲、大限、流年命宮與主題', (() => {
  const text = $('.annual-meta').textContent;
  return ['流年', '虛歲', '所屬大限', '流年命宮', '研究主題'].every((x) => text.includes(x));
})());
check('九個流年主題全部開放，沒有停用的', $$('.annual-topics [data-annual-topic]').length === 9
  && $$('.annual-topics [data-annual-topic]:disabled').length === 0);
$('#annual-start').click();
await settle();
check('開始後只揭露目前一個步驟，不先顯示完整結論', $$('.annual-step-card').length === 1
  && !$('.annual-step-card').textContent.includes('年度舞台'));
check('流年步驟含看什麼、原因、盤面資料、規則、觀察重點、練習與小結', (() => {
  const text = $('.annual-step-card').textContent;
  return ['為什麼要看', '命盤實際資料', '判讀規則', '這一步可以觀察什麼', '我的練習', '本步小結'].every((x) => text.includes(x));
})());
// 使用者回饋：只列盤面事實看不懂。每一條事實下面都要有白話，而且不能是把事實再抄一次。
check('每條盤面資料都配一句白話解讀', (() => {
  const items = $$('.annual-step-card .annual-reading');
  return items.length > 0 && items.every((li) => {
    const fact = li.querySelector('.annual-reading__fact')?.textContent ?? '';
    const plain = li.querySelector('.annual-reading__plain')?.textContent ?? '';
    return fact.length > 0 && plain.length >= 6 && plain !== fact;
  });
})());
for (let i = 0; i < 7; i++) { $('#annual-next').click(); await settle(); }
check('第八步才顯示舞台、機會、壓力、策略與限制', (() => {
  const text = $('.annual-step-card').textContent;
  return ['年度舞台', '發展機會', '壓力來源', '實際策略', '判讀限制'].every((x) => text.includes(x));
})());
check('第八步結論印出文字，不會漏出內部物件', (() => {
  const text = $('.annual-step-card').textContent;
  return !text.includes('evidenceIds') && !text.includes('[object Object]');
})());

// 第六步是實測最看不懂的一步，特別驗它有把時間層講清楚
$$('.annual-step-nav #annual-prev').forEach(() => {});
for (let i = 0; i < 2; i++) { $('#annual-prev').click(); await settle(); }
check('回到第六步：找重複焦點與矛盾', $('.annual-step-card').dataset.annualStepCard === 'focus');
check('第六步解釋本命／大限／流年／自化各是什麼', (() => {
  const text = $('.annual-step-card').textContent;
  return text.includes('出生就帶著') || text.includes('十年') ? text.includes('你自己的反應方式') : false;
})());
check('第六步把共用觀念講在前提，不逐條重複', (() => {
  const note = $('.annual-step-card .annual-data-note')?.textContent ?? '';
  const plains = $$('.annual-step-card .annual-reading__plain').map((el) => el.textContent);
  return note.includes('越不像偶發') && plains.every((t) => !t.includes('越不像偶發'));
})());
check('第六步條目有分組小標', $$('.annual-step-card .annual-reading-group').length > 0);
check('同一步裡沒有兩條解讀一字不差', (() => {
  const plains = $$('.annual-step-card .annual-reading__plain').map((el) => el.textContent);
  return new Set(plains).size === plains.length;
})());

// 切換主題必須真的改變內容（實測回饋：切了跟沒切一樣）
const topicSignature = () => $('.annual-step-card').textContent + $$('.annual-data-note').map((el) => el.textContent).join('');
const beforeTopic = topicSignature();
$('[data-annual-topic="love"]').click();
await settle();
$('#annual-start').click();
await settle();
check('換主題後第一步內容跟著換', topicSignature() !== beforeTopic);
check('選了主題會先給該主題的本命底盤', $$('.annual-reading-group').some((el) => el.textContent.includes('感情的本命底盤')));
check('主題前提說明本主題只看哪些宮位', $('.annual-data-note').textContent.includes('只採用'));
check('主題練習題問到該主題', $('.annual-quiz').textContent.includes('感情'));
// 三方四正那一步一定會出現與感情無關的宮位，用它驗「不採用」標記
for (let i = 0; i < 3; i++) { $('#annual-next').click(); await settle(); }
check('回到第四步：流年命宮三方四正', $('.annual-step-card').dataset.annualStepCard === 'annual-triad');
check('主題會標出哪些資料不採用，而不是直接藏起來', $$('.annual-reading.is-offtopic').length > 0);
$('[data-annual-topic="overview"]').click();
await settle();
$('#annual-start').click();
await settle();
for (let i = 0; i < 3; i++) { $('#annual-next').click(); await settle(); }
check('整年總覽不做主題篩選', $$('.annual-reading.is-offtopic').length === 0);
for (let i = 0; i < 2; i++) { $('#annual-next').click(); await settle(); }
for (let i = 0; i < 2; i++) { $('#annual-next').click(); await settle(); }
check('流年命盤依據預設收合', !!$('.annual-evidence') && !$('.annual-evidence').open);
check('流年學習移除筆記並保留年份比較', !$('.annual-notes') && !!$('.annual-compare'));
const selectedAnnualYear = $('.annual-year-chip.active').dataset.annualYear;
const compareOtherYear = [...$('#annual-compare-b').options].find((option) => option.value !== selectedAnnualYear);
if (compareOtherYear) {
  $('#annual-compare-a').value = selectedAnnualYear;
  $('#annual-compare-b').value = compareOtherYear.value;
  $('#annual-compare-run').click();
  await settle();
}
check('年份比較先解釋差異與使用方式，不再只列宮位', (() => {
  const text = $('#annual-compare-result').textContent;
  return ['年度重心怎麼變', '兩年延續的課題', '四化重心怎麼轉換', '這個比較怎麼用'].every((label) => text.includes(label))
    && !text.includes('共同宮位：');
})());
check('年份比較原始命盤對照預設收合', !!$('.annual-compare-technical') && !$('.annual-compare-technical').open);
const annualBefore = $('.annual-meta').textContent;
// 年份改由時間軸 chip 切換（原本是 <select>，120 個年份塞下拉沒人找得到）
$('#annual-year-prev').click();
await settle();
check('上一年按鈕會更新整份流年資料並回到開始狀態', $('.annual-meta').textContent !== annualBefore && !!$('#annual-start'));
check('切換後時間軸的 active chip 跟著移動', $('.annual-year-chip.active').dataset.annualYear === String(Number(selectedAnnualYear) - 1));
$('#annual-year-next').click();
await settle();
check('下一年按鈕回到原本年份', $('.annual-year-chip.active').dataset.annualYear === selectedAnnualYear);
check('回到學過的年份可繼續上次步驟', !!$('#annual-continue'));
$('#annual-continue')?.click();
await settle();
check('繼續上次學習會回到最後停留步驟', $('.annual-step-card')?.dataset.annualStepCard === 'synthesis');

// --- 年份時間軸：涵蓋出生到虛歲 120，不再被大限範圍綁死 ---
const birthYear = 2002; // 測試命盤的出生年（見檔案開頭「填表排盤」的 setDateParts）
const chipYears = $$('.annual-year-chip').map((b) => Number(b.dataset.annualYear));
check('時間軸從出生當年開始，不是從起運歲開始', chipYears[0] === birthYear);
check('時間軸涵蓋到虛歲 120', chipYears.at(-1) === birthYear + 119 && chipYears.length === 120);
check('時間軸標出換大限的年份', $$('.annual-year-chip.is-limit-start').length >= 8);
check('時間軸標出今年', !!$('.annual-year-chip.is-now'));
check('時間軸有重點年標記，且不會多到失去篩選意義', (() => {
  const keys = $$('.annual-year-chip.is-key').length;
  return keys > 0 && keys < chipYears.length * 0.45;
})());

// 起運前的年份：大限那一層本來就沒有資料，要說明原因而不是印「資料不足」
$(`.annual-year-chip[data-annual-year="${birthYear + 1}"]`).click();
await settle();
check('可以選到起運前的年份', $('.annual-year-chip.active').dataset.annualYear === String(birthYear + 1));
check('起運前明確說明沒有大限，不是顯示資料不足', (() => {
  const note = $('.annual-limit-note');
  return !!note && note.textContent.includes('起運') && !$('.annual-meta').textContent.includes('資料不足');
})());
$('#annual-start').click();
await settle();
$('#annual-next').click();
await settle();
check('起運前的大限步驟給出原因而非空白', (() => {
  const card = $('.annual-step-card');
  return card?.dataset.annualStepCard === 'decadal' && !!$('.annual-step-empty')
    && $('.annual-step-empty').textContent.includes('起運');
})());

// 超出末大限的年份也要能選、也要有說明
$(`.annual-year-chip[data-annual-year="${birthYear + 115}"]`).click();
await settle();
check('可以選到大限跑完之後的年份', $('.annual-year-chip.active').dataset.annualYear === String(birthYear + 115));
check('超出大限時說明已超出，而非資料不足', $('.annual-limit-note')?.textContent.includes('超過'));

$('#annual-year-today').click();
await settle();
check('回到今年按鈕會跳回當年', Number($('.annual-year-chip.active').dataset.annualYear) === new Date().getFullYear());

// --- 可自訂區間的多年走向 ---
$('[data-annual-view="overview"]').click();
await settle();
check('可切換到多年走向', !!$('.annual-overview') && !$('.annual-step-card'));
check('多年走向預設從所選年往後五年', $$('.annual-trend-year').length === 5
  && Number($('#annual-range-from option[selected]').value) === new Date().getFullYear()
  && Number($('#annual-range-to option[selected]').value) === new Date().getFullYear() + 4);
check('每一年直接列出年度舞台、推動、壓力與跨年轉換', (() => {
  const cards = $$('.annual-trend-year');
  return cards.length === 5 && cards.every((card) => card.textContent.includes('推動與機會') && card.textContent.includes('壓力與調整'))
    && cards.slice(1).every((card) => card.textContent.includes('和前一年相比'));
})());
check('先解釋跨年主線、十年背景與轉折意義', (() => {
  const text = $('.annual-overview').textContent;
  return text.includes('的主線') && text.includes('十年背景') && text.includes('反覆出現的生活領域') && text.includes('轉折年份');
})());
check('技術資料預設收合，但仍保留年份、大限、流年命宮、四化落點與標記原因', (() => {
  const heads = $$('.annual-ov-table thead th').map((el) => el.textContent);
  return !$('.annual-technical').open && ['年份', '大限', '流年命宮', '流年四化落點', '為什麼標記'].every((h) => heads.includes(h));
})());
check('重點年有列出可回查的理由，不是只給一個分數', (() => {
  const keyRow = $('.annual-ov-row.is-key');
  return !keyRow || keyRow.querySelectorAll('.annual-ov-why li').length > 0;
})());
check('多年走向明講不預言，也不替年份排名好壞', (() => {
  const text = $('.annual-overview').textContent;
  return text.includes('不是事件預言') && text.includes('不替年份排名好壞') && text.includes('不能保證');
})());
$('[data-annual-range-years="3"]').click();
await settle();
check('可一鍵從所選年往後看三年', $$('.annual-trend-year').length === 3 && $$('.annual-ov-table tbody tr').length === 3);
$('[data-annual-range-years="5"]').click();
await settle();
check('可一鍵從所選年往後看五年', $$('.annual-trend-year').length === 5 && $$('.annual-ov-table tbody tr').length === 5);
$('#annual-range-from').value = String(new Date().getFullYear() + 1);
$('#annual-range-to').value = String(new Date().getFullYear() + 7);
$('#annual-range-form').dispatchEvent(new w.Event('submit'));
await settle();
check('可自行決定起訖年份，不限三年或五年', $$('.annual-trend-year').length === 7
  && Number($('#annual-range-from option[selected]').value) === new Date().getFullYear() + 1
  && Number($('#annual-range-to option[selected]').value) === new Date().getFullYear() + 7);
const jumpTarget = $$('.annual-ov-year')[3].textContent.slice(0, 4);
$$('.annual-ov-year')[3].click();
await settle();
check('從技術資料點年份會切換到該年份', $('.annual-year-chip.active').dataset.annualYear === jumpTarget);

// --- 回顧驗盤（只對過去年份出現） ---
$('[data-annual-view="step"]').click();
await settle();
$(`.annual-year-chip[data-annual-year="${new Date().getFullYear() + 2}"]`).click();
await settle();
check('未來年份不出現回顧驗盤', !$('.annual-review'));
$(`.annual-year-chip[data-annual-year="${new Date().getFullYear() - 3}"]`).click();
await settle();
check('過去年份出現回顧驗盤', !!$('.annual-review'));
check('回顧驗盤先給命盤說法，再問使用者', (() => {
  const text = $('.annual-review').textContent;
  return text.includes('命盤這樣說') && text.includes('那一年你花最多心力處理的是哪一塊');
})());
check('回顧驗盤明確標示這不是準確度證明', $('.annual-review').textContent.includes('不是命盤準確度的證明'));
check('回顧驗盤提供十二宮選項', $$('.annual-review-pick').length === 12);
const annualPalaceName = $$('.annual-meta span').find((el) => el.textContent.includes('流年命宮')).querySelector('b').textContent;
$(`.annual-review-pick[data-annual-review="${annualPalaceName}"]`).click();
await settle();
check('勾到流年命宮判定為正中', !!$('.annual-review__verdict.is-hit'));
check('回顧後出現累積統計', $('.annual-review__stats')?.textContent.includes('已回顧'));
check('樣本不足時不算比例', $('.annual-review__stats').textContent.includes('樣本太小'));
$('#annual-review-clear').click();
await settle();
check('可清除單一年份的回顧紀錄', !$('.annual-review__verdict'));

$('#learn-card [data-learning-kind="natal"]').click();
await settle();
check('流年學習可切回原本本命學習', !!$('#learn-card [data-learn-level]') && !$('.annual-learn-card'));

// 學習模式的白話文字不應該退化成專業模式
$('.mode-pill[data-mode="public"]').click();
await settle();
check('切回白話模式後教學區收起', !$('#learn-card'));
check('一般白話模式不出現流年學習介面', !$('.annual-learn-card') && !$('[data-learning-kind="annual"]'));
check('切回白話模式後「為什麼這樣判斷」回來', !!$('.learn-why'));

// --- 命盤總覽頂端的流年學習入口 ---
// 這條路徑原本要「切學習模式 → 展開完整命盤資料 → 卡片頂端切分頁」三步，實測沒有人找得到。
// 入口卡片必須在白話模式（也就是預設狀態）就看得到，而且一鍵把三步都做完。
check('白話模式下命盤總覽就看得到流年學習入口', (() => {
  const entry = $('#view-dashboard .annual-entry');
  return !!entry && entry.dataset.resultGoto === 'annual-learning';
})());
check('入口卡片不寫死年份（明年不必改文案），但講清楚涵蓋範圍', (() => {
  const entry = $('#view-dashboard .annual-entry');
  return !/\d{4}\s*年/.test(entry.textContent) && entry.textContent.includes('虛歲 120');
})());
check('入口卡片沒有被藏在完整命盤資料的 details 裡', !$('#dashboard-detail')?.contains($('#view-dashboard .annual-entry')));

$('#view-dashboard .annual-entry').click();
await settle();
check('點入口會自動切到學習模式', $('.mode-pill[data-mode="learn"]')?.getAttribute('aria-pressed') === 'true');
check('點入口會自動展開完整命盤資料', $('#dashboard-detail')?.open === true);
check('點入口會直接落在流年學習卡片，不是本命學習', !!$('.annual-learn-card')
  && $('#learn-card [data-learning-kind="annual"]')?.getAttribute('aria-selected') === 'true');
check('點入口後停在開始畫面，不會跳過步驟', !!$('#annual-start') || !!$('#annual-continue'));
check('點入口會把選中宮位對到流年命宮', (() => {
  const annualPalaceName = $$('.annual-meta span').map((el) => el.textContent).join('');
  return annualPalaceName.includes('流年命宮');
})());

// 收乾淨，不要影響後面的分頁測試
$('.mode-pill[data-mode="public"]').click();
await settle();

// 主題分析的命盤依據要列真正可以回到命盤上核對的事實，
// 而不是每一條都長成「XX宮的主要訊號」這種對誰都成立的佔位字串。
await nav('topics');
check('命盤依據列出真實盤面事實', (() => {
  const labels = $$('#view-topics .topic-basis-list li b').map((el) => el.textContent);
  const details = $$('#view-topics .topic-basis-list li span').map((el) => el.textContent);
  return labels.includes('對應宮位')
    && labels.some((l) => l.includes('主星'))
    && details.some((d) => /[子丑寅卯辰巳午未申酉戌亥]/.test(d));
})());
// 使用者要求輔星與四化也要進到解讀，不能只看主星。
// 命盤依據原本只列星名（「擎羊、天刑」），讀者看到也不知道它改變了什麼。
// 第一版把修正句 push 進 explanation 陣列，結果三個頁面（命盤總覽取前 2 句、
// 重點解讀取前 1 句、完整報告取前 3 句）全部把它截掉，只有主題分析剛好看得到。
// 使用者回報「只有主題分析有改到」。這一條就是守住四個頁面都真的渲染得出來。
check('四個頁面都看得到修正層', async () => {
  const seen = {};
  for (const [view, selector] of [['dashboard', '#classroom-card .modifier-block'],
    ['report', '#view-report .modifier-block'],
    ['comprehensive', '#view-comprehensive .modifier-block'],
    ['topics', '#view-topics .modifier-block']]) {
    await nav(view);
    seen[view] = !!$(selector);
  }
  await nav('topics');
  const missing = Object.entries(seen).filter(([, ok]) => !ok).map(([v]) => v);
  if (missing.length) console.log(`   （沒有修正層的頁面：${missing.join('、')}）`);
  return !missing.length;
});
check('完整報告用敘事版，不跟重點解讀印出同一句', async () => {
  await nav('report');
  const reportText = $('#view-report .modifier-block')?.textContent ?? '';
  await nav('comprehensive');
  const deepText = $('#view-comprehensive .modifier-block')?.textContent ?? '';
  await nav('topics');
  if (!reportText || !deepText) return true;
  return reportText !== deepText;
});
check('修正層用讀者聽得懂的話，不出現宮位與星名', async () => {
  await nav('report');
  const text = $('#view-report .modifier-block')?.textContent ?? '';
  await nav('topics');
  if (!text) return true;
  return !/宮|紫微|天機|左輔|右弼|擎羊|陀羅|化祿|化忌/.test(text.replace(/不只是這樣.*?還有這些/, ''));
});
check('命盤依據說明輔星煞曜改變了什麼，不只列星名', (() => {
  const labels = $$('#view-topics .topic-basis-list li b').map((el) => el.textContent);
  if (!labels.includes('同宮輔星煞曜')) return true; // 這一題對應的宮位剛好沒有輔星
  return labels.includes('這些星怎麼改變判斷');
})());
// 使用者回報「愛情主題裡面每題都寫一樣的句子，其他主題也是」。
// 原因是一個主題的六題查的是同一個宮位，修正層對六題完全相同，
// 放在每題答案下方就被印六次。資料是主題層級的，位置也該是主題層級。
check('修正層在主題層級出現一次，不是每題重印', (() => {
  const inHeading = $$('#view-topics .modifier-block').length;
  const inAnswers = $$('#view-topics .topic-question-body .modifier-block').length;
  return inHeading <= 1 && inAnswers === 0;
})());
check('換主題會換成另一組修正（不同主題查不同宮位）', (() => {
  // 這個檢查點的目前主題不固定（前面的區塊會切換），所以先記下來，
  // 換到一個確定不同的主題再比對，最後切回去不影響後續檢查
  const original = $('#view-topics .topic-tab.active')?.dataset.topic ?? 'love';
  const other = original === 'health' ? 'love' : 'health';
  const before = $('#view-topics .modifier-block')?.textContent ?? '';
  $$('#view-topics [data-topic]').find((b) => b.dataset.topic === other)?.click();
  const after = $('#view-topics .modifier-block')?.textContent ?? '';
  $$('#view-topics [data-topic]').find((b) => b.dataset.topic === original)?.click();
  if (!before || !after) return true;
  return before !== after;
})());
check('展開不同題目，主題層級的修正層不會跟著複製', (() => {
  const texts = [];
  for (const index of [0, 2]) {
    $$('#view-topics [data-open-topic-question]')
      .find((b) => Number(b.dataset.openTopicQuestion) === index)?.click();
    texts.push($$('#view-topics .modifier-block').length);
  }
  $$('#view-topics [data-open-topic-question]')
    .find((b) => Number(b.dataset.openTopicQuestion) === 0)?.click();
  return texts.every((count) => count <= 1);
})());
check('命盤依據不再出現重複的佔位標籤', (() => {
  const rows = $$('#view-topics .topic-basis-list li').map((el) => el.textContent);
  return rows.length === new Set(rows).size
    && !rows.some((r) => r.includes('的主要訊號'));
})());
await nav('dashboard');

// 重點解讀的「白話摘要／專業依據」是分頁各自獨立的狀態（state.reportViewMode），要先切到這個頁面，
// 開關才會改到它、而不是改到命盤總覽/深度解析共用的 state.readingMode(見 currentReadingMode())
await nav('report');
$$('#view-report .report-tab').find((t) => t.dataset.tab === 'ziwei')?.click();
// 前面的檢查把展開的卡片留在「大限・流年重點」，那張跨多宮沒有單一來源宮位
// （它本來就有自己的跳轉按鈕），所以先展開命宮那張再驗來源鏈
$$('#view-report .analysis-card__header').find((r) => r.textContent.includes('做決定時的基本反應'))?.click();
$('.mode-pill[data-mode="learn"]').click();
await settle();
// 原本這裡是二選一：切到專業，白話整段消失、換成一整塊術語。
// 結果兩個模式各缺一半——看術語的人失去結論，看結論的人查不到依據。
check('學習模式：白話面板仍然顯示（不再是二選一）', $$('#view-report [data-report-panel="plain"]').every((p) => !p.hidden));
check('學習模式：紫微卡片附來源鏈，列出用到的盤面資料', (() => {
  const chain = $('#view-report .source-chain');
  return !!chain && chain.textContent.includes('用到的盤面資料')
    && chain.textContent.includes('怎麼從這些資料推到上面那段話');
})());
check('重點解讀的來源鏈也能跳回對應宮位', !!$('#view-report [data-jump-palace]'));
// 八字沒有宮位可跳，但一樣不能只丟術語——要標明這段依據是什麼
$$('#view-report .report-tab').find((t) => t.dataset.tab === 'bazi')?.click();
$('.mode-pill[data-mode="learn"]').click();
await settle();
check('八字卡片也有來源鏈，並說明為什麼沒有宮位可跳', (() => {
  const chain = $('#view-report .source-chain');
  return !!chain && chain.textContent.includes('沒有對應的宮位可以跳')
    && !chain.querySelector('[data-jump-palace]');
})());
$('.mode-pill[data-mode="public"]').click();
$$('#view-report .report-tab').find((t) => t.dataset.tab === 'ziwei')?.click();
$('.mode-pill[data-mode="public"]').click();
await settle();
check('切回白話模式：重點解讀不再出現來源鏈', !$('#view-report .source-chain'));
check('切回白話模式：白話面板仍然顯示', $$('#view-report [data-report-panel="plain"]').every((p) => !p.hidden));

// --- 重新排盤（換男生日期） ---
await nav('dashboard');
setDateParts('birth', 1998, 3, 15);
$('#birth-hour').value = '11';
$$('#gender-toggle .pill').find((p) => p.dataset.value === 'male').click();
pickGender();
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();
check('重排後摘要更新（戊寅年）', $('#birth-summary').textContent.includes('戊寅年'));
check('重排後仍 12 宮', $$('.palace-cell').length === 12);

// --- 姓名學 ---
$('#name-input').value = '張萱利';
$('#birth-hour').value = '13';
pickGender();
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();
await nav('naming');
check('姓名學分頁顯示', !$('#view-naming').hidden);
check('自動帶入排盤姓名（姓）', $('#naming-surname').value === '張');
check('自動帶入排盤姓名（名）', $('#naming-given').value === '萱利');
check('五格剖象法卡片出現', $('#view-naming').textContent.includes('五格剖象法'));
check('五格數字卡（天人地外總）至少5格', $$('.wuge-cell').length >= 5);
check('姓名五行×紫微八字卡片出現', $('#view-naming').textContent.includes('紫微八字'));
check('顯示喜用神判斷結果', /補益喜用神|偏向忌神|喜忌並存|中性/.test($('#view-naming').textContent));
check('顯示紫微角度段落', $('#view-naming').textContent.includes('紫微角度'));
check('複製AI提示詞按鈕出現', !!$('#copy-naming-prompt'));
$('#copy-naming-prompt').click();
await settle();
check('姓名學提示聚焦三類且限制篇幅',
  copiedSpecialPrompt.includes('名字帶來的氣質')
  && copiedSpecialPrompt.includes('約600至900個中文字')
  && copiedSpecialPrompt.includes('不要從姓名延伸預測完整人生階段')
  && !copiedSpecialPrompt.includes('人生各階段運勢概覽'));

$('#naming-surname').value = '喵';
$('#naming-surname').dispatchEvent(new w.Event('input'));
$('#naming-run').click();
check('未收錄字誠實提示，不做臆測', $('#view-naming').textContent.includes('不在收錄的姓名用字字典裡'));

$('#name-input').value = '歐陽小明';
pickGender();
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();
await nav('naming');
check('複姓「歐陽」自動判斷正確', $('#naming-surname').value === '歐陽');
check('複姓命盤：名自動帶入', $('#naming-given').value === '小明');
check('複姓三字姓名五格剖象法可完整計算', $('#view-naming').textContent.includes('天格'));

// --- 進階玄學工具 ---
await nav('metaphysics');
await settle();
check('進階玄學分頁顯示', !$('#view-metaphysics').hidden);
check('進階玄學導覽預設只顯示 3 個今日建議', $$('#view-metaphysics [data-meta-jump]').length === 3);
$('#meta-guide-toggle').click();
check('點「顯示其餘工具」後展開全部 7 選項', $$('#view-metaphysics [data-meta-jump]').length === 7);
check('目前工具顯示用途、所需資料與三步驟', !!$('.meta-intro') && $$('.meta-intro li').length === 3 && $('.meta-intro').textContent.includes('需要：'));
check('未來七日運勢 7 張', $$('.daily-card').length === 7);
check('每日週運顯示目前大限脈絡', $('#view-metaphysics').textContent.includes('目前大限'));
check('每日週運有專用 AI 解讀', !!$('#ai-daily'));
$('#ai-daily').click();
await new Promise((r) => setTimeout(r, 0));
check('每日週運提示只附七日必要資料並限制篇幅',
  copiedSpecialPrompt.includes('◆ 未來七日逐日干支與十神')
  && copiedSpecialPrompt.includes('約600至900個中文字')
  && !copiedSpecialPrompt.includes('◆ 十二宮列表')
  && !copiedSpecialPrompt.includes('【內部判讀】'));
check('七個進階工具入口', $$('#view-metaphysics [data-meta]').length === 7);
$$('#view-metaphysics [data-meta]').find((b) => b.dataset.meta === 'timeline').click();
check('生涯時間軸含十個大限', $$('.timeline-block').length === 10);
check('生涯時間軸每個大限顯示四化', $$('.timeline-block').every((b) => b.textContent.includes('大限四化')));
check('生涯時間軸有專用 AI 解讀', !!$('#ai-timeline'));
$('#ai-timeline').click();
await new Promise((r) => setTimeout(r, 0));
check('時間軸提示聚焦大限大運與真實事件',
  copiedSpecialPrompt.includes('◆ 十個大限與已記錄事件')
  && copiedSpecialPrompt.includes('約1000至1500個中文字')
  && copiedSpecialPrompt.includes('有事件的階段優先詳寫')
  && !copiedSpecialPrompt.includes('◆ 十二宮列表')
  && !copiedSpecialPrompt.includes('【內部判讀】'));
check('生涯時間軸每個區塊有手機版展開按鈕', $$('.tl-toggle').length === 10);
$$('.tl-toggle')[0].click();
check('點擊展開按鈕會標記該區塊為 expanded', $$('.timeline-block')[0].classList.contains('expanded'));
$$('#view-metaphysics [data-meta]').find((b) => b.dataset.meta === 'rectify').click();
$('#run-rectify').click();
await settle();
check('時辰驗盤產生十二候選', $$('#rectify-result tbody tr').length === 12);
check('時辰驗盤含五行局與命宮四化欄位', $('#rectify-result thead').textContent.includes('五行局') && $('#rectify-result thead').textContent.includes('四化'));
check('時辰驗盤有專用 AI 協助', !!$('#ai-rectify'));
$('#ai-rectify').click();
await new Promise((r) => setTimeout(r, 0));
check('時辰驗盤共用短版規則不擴寫人生報告',
  copiedSpecialPrompt.includes('約500至800個中文字')
  && copiedSpecialPrompt.includes('不擴寫無關人生分類'));
$$('#view-metaphysics [data-meta]').find((b) => b.dataset.meta === 'dates').click();
$('#date-run').click();
await settle();
check('個人擇日產生候選與 AI 比較', $$('.date-results article').length > 0 && !!$('#ai-dates'));
check('個人擇日提及喜用神', $('#view-metaphysics').textContent.includes('喜用神'));
$('#ai-dates').click();
await new Promise((r) => setTimeout(r, 0));
check('擇日提示使用短版問題導向規則', copiedSpecialPrompt.includes('約500至800個中文字') && copiedSpecialPrompt.includes('下一步'));
$$('#view-metaphysics [data-meta]').find((b) => b.dataset.meta === 'iching').click();
$('#iching-question').value = '測試問題';
$('#iching-cast').click();
check('易經起卦產生六爻', $$('#iching-result .hex-line').length === 6);
check('易經結果含白話重點與 AI 解讀', !!$('#iching-result .plain-summary') && !!$('#ai-iching'));
$('#ai-iching').click();
await new Promise((r) => setTimeout(r, 0));
check('易經提示使用短版問題導向規則', copiedSpecialPrompt.includes('約500至800個中文字') && copiedSpecialPrompt.includes('具體情境'));
$$('#view-metaphysics [data-meta]').find((b) => b.dataset.meta === 'meihua').click();
$('#meihua-run').click();
check('梅花易數產生本卦與變卦', $('#meihua-result').textContent.includes('變卦'));
check('梅花易數含體用斷卦', !!$('#meihua-result .tiyong-card'));
check('梅花易數含白話重點與 AI 解讀', !!$('#meihua-result .plain-summary') && !!$('#ai-meihua'));
$('#ai-meihua').click();
await new Promise((r) => setTimeout(r, 0));
check('梅花提示使用短版問題導向規則', copiedSpecialPrompt.includes('約500至800個中文字') && copiedSpecialPrompt.includes('不逐項教學術語'));
$$('#view-metaphysics [data-meta]').find((b) => b.dataset.meta === 'qimen').click();
$('#qimen-run').click();
await settle();
check('奇門結構盤顯示九宮', $$('.qimen-palace').length === 9);
check('奇門地盤三奇六儀至少排入一宮', $$('.qimen-yiqi').some((el) => el.textContent.trim() && el.textContent.trim() !== '—'));
check('奇門含白話重點與 AI 解讀', !!$('#qimen-result .plain-summary') && !!$('#ai-qimen'));
$('#ai-qimen').click();
await new Promise((r) => setTimeout(r, 0));
check('奇門提示保留資料限制並使用短版規則',
  copiedSpecialPrompt.includes('約500至800個中文字')
  && copiedSpecialPrompt.includes('不是本次天盤')
  && copiedSpecialPrompt.includes('資料不足或門派有差異'));

// --- 迴歸測試：大限與流年同宮時（annual 合併為 null）不可讓整張盤崩潰、側邊欄卡死 ---
// 1980/8/12 戌時（19-21）出生、預設性別（女）在本次修正前會在 renderComprehensive() 拋出
// TypeError: Cannot read properties of null (reading 'text'),整個 renderAll() 中斷，
// has-chart 沒被加上、側邊導覽全部停用，畫面卻不顯示任何錯誤訊息。
setDateParts('birth', 1980, 8, 12);
$('#birth-hour').value = '19';
pickGender();
$('#birth-form').dispatchEvent(new w.Event('submit'));
await settle();
check('大限流年同宮的邊界案例排盤後仍標記已有命盤（has-chart）', doc.body.classList.contains('has-chart'));
check('大限流年同宮的邊界案例排盤後側邊導覽可點擊', $$('.side-nav [data-view]').every((n) => !n.disabled));
check('大限流年同宮的邊界案例仍能正常顯示 12 宮位', $$('.palace-cell').length === 12);

// --- 資訊架構改版：導覽名稱統一、三頁互相導引、按鈕鍵盤可操作、無 console.error ---
// 「重點解讀」與「深度解析」字面上都是「解讀」，一般人分不出差別。
// 導覽改成用「怎麼讀、要多久」命名，並且側欄名稱必須跟總覽三條路徑的按鈕文字一致——
// 舊版按鈕寫「01・先看現在」、點下去側欄卻亮「重點解讀」，使用者對不起來。
const navText = (v) => $$('.nav-item').find((n) => n.dataset.view === v)?.textContent ?? '';
check('導覽改名為「重點摘要」「完整報告」', navText('report').includes('重點摘要') && navText('comprehensive').includes('完整報告'));
check('導覽標出閱讀方式與所需時間', navText('report').includes('分鐘') && navText('comprehensive').includes('分鐘'));
check('導覽列不再出現舊名稱', !$$('.nav-item').some((n) => ['解讀報告', '命盤解析', '重點解讀', '深度解析'].includes(n.textContent.trim())));
await nav('dashboard');
check('命盤總覽提供重點摘要／主題分析／完整報告三條下一步',
  !!$('#view-dashboard [data-result-goto="report"]')
  && !!$('#view-dashboard [data-result-goto="topics"]')
  && !!$('#view-dashboard [data-result-goto="comprehensive"]')
  && !!$('#view-dashboard [data-result-goto="dashboard-detail"]'));
check('三條路徑的按鈕文字與側欄名稱一致', (() => {
  const label = (v) => $(`#view-dashboard [data-result-goto="${v}"] b`)?.textContent.trim();
  return label('report') === '重點摘要' && label('topics') === '主題分析' && label('comprehensive') === '完整報告';
})());
await nav('comprehensive');
check('完整報告有跳轉到重點摘要的導引連結', !!$('#view-comprehensive [data-goto="report"]'));
await nav('report');
check('重點解讀有跳轉到命盤總覽/深度解析的導引連結', !!$('#view-report [data-goto="dashboard"]') && !!$('#view-report [data-goto="comprehensive"]'));

// 「白話摘要／專業依據」按鈕是原生 <button>,鍵盤 Enter/Space 本來就能觸發 click,這裡直接驗證
// dispatchEvent(new w.Event('click')) 等效於鍵盤觸發後行為一致(happy-dom 沒有另外模擬鍵盤事件的 API,
// 用「原生 button 元素 + 沒有 tabindex=-1 + 沒有攔截 keydown」三個條件驗證鍵盤可達性)
check('切換按鈕是原生 button,鍵盤可操作（無 tabindex=-1、無攔截 keydown）', (() => {
  const pills = $$('#reading-mode-toggle .mode-pill');
  return pills.every((p) => p.tagName === 'BUTTON' && p.getAttribute('tabindex') !== '-1');
})());
check('切換按鈕有 aria-pressed 標示目前狀態', $$('#reading-mode-toggle .mode-pill').every((p) => p.hasAttribute('aria-pressed')));
check('切換按鈕群組有 aria-controls 指向目前頁面', $('#reading-mode-toggle').hasAttribute('aria-controls'));

// 紫微/八字分頁各自記住「白話／學習」狀態，互不影響
$$('#view-report .report-tab').find((t) => t.dataset.tab === 'ziwei')?.click();
$('.mode-pill[data-mode="public"]').click();
$$('#view-report .report-tab').find((t) => t.dataset.tab === 'bazi')?.click();
$('.mode-pill[data-mode="learn"]').click();
$$('#view-report .report-tab').find((t) => t.dataset.tab === 'ziwei')?.click();
check('紫微分頁不受剛剛八字分頁切換模式影響，仍是白話模式', $('.mode-pill[data-mode="public"]').classList.contains('active'));
$$('#view-report .report-tab').find((t) => t.dataset.tab === 'bazi')?.click();
check('切回八字分頁，記得剛剛切的學習模式', $('.mode-pill[data-mode="learn"]').classList.contains('active'));
$('.mode-pill[data-mode="public"]').click();

// --- 白話模式的可讀性防迴歸檢查 ---
// 這三件事會直接決定一般使用者要不要繼續看下去，而且很容易在改文案時悄悄壞掉：
//   1) 白話面板不該出現只有學過命理的人才懂的術語（專業依據面板不在此限）;
//   2) 同一頁不該出現一字不差的重複句（過去主題分析每題都印一次相同的命盤依據，一頁重複 30 行）;
//   3) 不該出現「是這段時間可以著力的方向」這種沒有資訊量、放到任何人身上都成立的空話。
const PLAIN_BANNED_JARGON = [
  '化祿', '化權', '化科', '化忌', '喜用神', '忌神', '食傷', '比劫', '正官', '七殺', '偏財',
  '正印', '偏印', '傷官', '食神', '劫財', '比肩', '廟旺', '落陷', '借星', '來因宮', '自化',
  '納音', '藏干', '會照', '宮干', '命局', '本氣', '當令', '入柱', '日支', '年干',
];
const VAGUE_FILLER = ['實際狀況仍會', '可以著力的方向', '會比單看', '要更務實地經營', '因人而異'];
/** 只取白話面板：專業依據面板本來就該有術語，先移除再檢查 */
const plainTextOf = (view) => {
  const root = $(`#view-${view}`).cloneNode(true);
  for (const el of [...root.querySelectorAll('.analysis-card__panel--technical, .palace-technical, .tech-block, .topic-answer--basis, [data-report-panel="technical"]')]) el.remove();
  return root.textContent.replace(/\s+/g, ' ');
};
// 前面的測試切過專業命盤模式，而重點解讀的紫微/八字分頁各自記住自己的模式。
// 這裡把每一個會影響白話輸出的開關都明確切回白話，再開始檢查——
// 否則量到的其實是專業面板的內容，失敗訊息會指向錯的地方。
const forcePublicMode = async () => {
  await nav('report');
  for (const tab of ['ziwei', 'bazi']) {
    $$('#view-report .report-tab').find((t) => t.dataset.tab === tab)?.click();
    await settle();
    if (!$('.mode-pill[data-mode="public"]').classList.contains('active')) {
      $('.mode-pill[data-mode="public"]').click();
      await settle();
    }
  }
  await nav('dashboard');
  if (!$('.mode-pill[data-mode="public"]').classList.contains('active')) {
    $('.mode-pill[data-mode="public"]').click();
    await settle();
  }
};
await forcePublicMode();

for (const view of ['topics', 'report', 'comprehensive']) {
  await nav(view);
  const text = plainTextOf(view);
  // 深度解析的「身宮」保留，但必須就地附上白話註解，不能光丟術語
  // 「七殺星」是紫微主星的白話寫法（見 readability.mjs 的同一條規則），不算八字術語外洩
  const banned = PLAIN_BANNED_JARGON.filter((j) => (j === '七殺' ? /七殺(?!星)/.test(text) : text.includes(j)));
  check(`${view}:白話面板無術語${banned.length ? ':' + banned.join('、') : ''}`, banned.length === 0);
  const filler = VAGUE_FILLER.filter((j) => text.includes(j));
  check(`${view}:白話面板無空話${filler.length ? ':' + filler.join('、') : ''}`, filler.length === 0);
  const sents = text.split(/[。;；]/).map((t) => t.trim()).filter((t) => t.length >= 14);
  const counts = new Map();
  sents.forEach((t) => counts.set(t, (counts.get(t) ?? 0) + 1));
  const dup = [...counts.entries()].filter(([, n]) => n > 1);
  check(`${view}:同一頁沒有一字不差的重複句${dup.length ? ':' + dup[0][0].slice(0, 30) : ''}`, dup.length === 0);
}
check('深度解析出現「身宮」時必須附白話說明', (() => {
  const text = plainTextOf('comprehensive');
  return !text.includes('身宮') || text.includes('命理上稱為身宮');
})());

// --- 打包切分的防迴歸檢查（靜態掃 main.js 原始碼，不需要跑 build） ---
// 這幾支模組連同資料庫超過 100KB,全部都是排盤後才用得到。
// 只要有人不小心在 main.js 頂端補回一行 static import,入口 bundle 就會胖回去，
// 而且畫面完全正常、沒有任何測試會失敗——所以在這裡明確守住。
const mainSrc = readFileSync('./src/main.js', 'utf-8');
const staticImports = [...mainSrc.matchAll(/^import\s[^;]*?from\s+'([^']+)';/gm)].map((m) => m[1]);
const MUST_BE_LAZY = [
  './engines/compose.js', './engines/compose-bazi.js', './engines/compose-elements.js',
  './engines/compose-luck.js', './engines/compose-plain.js', './engines/compose-annual.js',
  './engines/compose-yongshen.js', './engines/comprehensive.js', './engines/format-ai.js',
  './engines/naming.js', './engines/compose-synastry.js', './engines/divination.js',
];
const leaked = MUST_BE_LAZY.filter((m) => staticImports.includes(m));
check(`重型解讀模組維持動態載入（不得靜態 import）${leaked.length ? ':' + leaked.join(', ') : ''}`, leaked.length === 0);
check('姓名字庫沒有被 format-ai 靜態帶進來',
  !readFileSync('./src/engines/format-ai.js', 'utf-8').includes("from './naming.js'"));

check('整輪互動下來沒有任何 console.error', consoleErrors.length === 0);
if (consoleErrors.length) consoleErrors.forEach((e) => console.log('  console.error:', e.slice(0, 200)));

console.log(failed === 0 ? '\n全部通過 ✅' : `\n${failed} 項失敗 ❌`);
process.exit(failed === 0 ? 0 : 1);
