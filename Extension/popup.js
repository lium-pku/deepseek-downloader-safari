/**
 * DS Session Downloader — Popup Script
 */

const BUILD_ID = '20260601.4';

const OBSIDIAN_VAULT_PATH = '/Users/rainandrose/KnowledgeBases/个人知识库';

const PROMPT_LABELS = {
  restate:      '重述（保留细节）',
  summarize:    '总结',
  knowledge:    '知识点汇总',
  troubleshoot: 'Troubleshoot 指南',
  steps:        '执行步骤汇总',
  brainstorm:   'Brainstorm 总结',
};

// ---- UI helpers ----

const buildInfoEl = document.getElementById('build-info');
const statusEl   = document.getElementById('status');
const exportToObsidianEl = document.getElementById('export-to-obsidian');
const obsidianJumpEl = document.getElementById('obsidian-jump');
const allButtons = () => document.querySelectorAll('button, select, input[type="checkbox"]');

function renderBuildInfo() {
  const manifest = browser.runtime.getManifest();
  buildInfoEl.textContent = `v${manifest.version} (build ${BUILD_ID})`;
}

function showStatus(msg, type = 'info') {
  statusEl.textContent = msg;
  statusEl.className   = `status ${type}`;
}

function setUIBusy(busy) {
  allButtons().forEach((el) => { el.disabled = busy; });
}

function syncObsidianControls() {
  const enabled = exportToObsidianEl.checked;
  obsidianJumpEl.disabled = !enabled;
  if (!enabled) {
    obsidianJumpEl.checked = false;
  }
}

function getExportOptions() {
  return {
    destination: exportToObsidianEl.checked ? 'obsidian' : 'download',
    jumpToObsidian: exportToObsidianEl.checked ? obsidianJumpEl.checked : false,
    obsidianVaultPath: OBSIDIAN_VAULT_PATH,
  };
}

// ---- Communicate with content script ----

async function getActiveTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendToContent(action, extra = {}) {
  const tab = await getActiveTab();
  return browser.tabs.sendMessage(tab.id, { action, ...extra });
}

// Listen for progress messages pushed from the content script
browser.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'progress') {
    showStatus(msg.message, 'info');
  }
});

// ---- Generic action runner ----

async function runAction(action, extra = {}, busyLabel = '处理中...') {
  setUIBusy(true);
  showStatus(busyLabel, 'info');
  try {
    const result = await sendToContent(action, extra);
    if (result == null) {
      showStatus('✗ 失败：未收到内容脚本响应', 'error');
      return;
    }
    if (result?.success) {
      if (result.summary) {
        showStatus(`✓ ${result.summary}`, 'success');
      } else {
        const extra = result.messageCount != null ? `共 ${result.messageCount} 条消息` : '';
        showStatus(`✓ 导出成功！${extra}`, 'success');
      }
    } else {
      showStatus(`✗ 失败：${result?.error || '未知错误'}`, 'error');
    }
  } catch (err) {
    // If content script hasn't loaded (wrong page or first install)
    const errMsg = String(err?.message || err || '未知错误');
    if (errMsg.includes('Could not establish connection') ||
        errMsg.includes('No tab')) {
      showStatus('✗ 请在 DeepSeek 聊天页面使用此插件。', 'error');
    } else {
      showStatus(`✗ 错误：${errMsg}`, 'error');
    }
  } finally {
    setUIBusy(false);
  }
}

// ---- Button handlers ----

renderBuildInfo();

document.getElementById('btn-export-all').addEventListener('click', () => {
  runAction('exportConversation', getExportOptions(), '正在加载并提取全部消息...');
});

document.getElementById('btn-preview-prompt').addEventListener('click', () => {
  const promptKey  = document.getElementById('prompt-select').value;
  const promptName = PROMPT_LABELS[promptKey] || promptKey;
  runAction('previewPrompt', { promptKey }, `正在填入「${promptName}」提示词预览...`);
});

document.getElementById('btn-export-prompt').addEventListener('click', () => {
  const promptKey  = document.getElementById('prompt-select').value;
  const promptName = PROMPT_LABELS[promptKey] || promptKey;
  runAction('exportWithPrompt', { promptKey, ...getExportOptions() }, `正在使用「${promptName}」提示词...`);
});

document.getElementById('btn-export-last').addEventListener('click', () => {
  runAction('exportLastResponse', getExportOptions(), '正在提取最后一条回答...');
});

document.getElementById('btn-diagnose').addEventListener('click', () => {
  runAction('debugExtraction', {}, '正在收集并导出诊断信息...');
});

exportToObsidianEl.addEventListener('change', syncObsidianControls);
syncObsidianControls();
