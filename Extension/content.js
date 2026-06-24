/**
 * DS Session Downloader — Content Script
 * Runs on: https://chat.deepseek.com/*
 *
 * If DeepSeek updates their DOM and selectors break, open DevTools on the
 * chat page and inspect the message elements, then update the SELECTORS
 * object at the top of this file accordingly.
 */
(function () {
  'use strict';

  // ============================================================
  // CONFIGURATION
  // ============================================================

  const CFG = {
    /** Max ms to wait for DeepSeek to finish generating a response */
    responseTimeout: 180_000,
    /** Polling interval (ms) when waiting for generation to finish */
    pollInterval:    500,
    /** Pause between scroll steps (ms) — increase on slow connections */
    scrollPause:     700,
    /** How many pixels to scroll per step when scanning messages */
    scrollStep:      600,
  };

  const BUILD_ID = '20260601.4';
  const OBSIDIAN = {
    vaultRoot: '/Users/rainandrose/KnowledgeBases/个人知识库',
    vaultName: '个人知识库',
    downloadDir: 'download',
  };

  /**
   * CSS selectors used to locate DeepSeek DOM elements.
   * DeepSeek uses CSS-module hashed class names that can change on each
   * deployment.  Each list is tried IN ORDER; the first match wins.
   * If nothing works, the code falls back to structural heuristics.
   */
  const SEL = {
    /** Outermost scrollable chat container */
    chatScroll: [
      // Current DeepSeek layout (2025)
      'div[class*="chat-body"]',
      'div[class*="chatBody"]',
      'div[class*="conversation-body"]',
      'div[class*="message-list"]',
      'div[class*="messageList"]',
      // Generic fallbacks
      'main > div[style*="overflow"]',
      'main',
    ],

    /** Each individual message wrapper (one per turn) */
    messageItem: [
      // Known DeepSeek class fragments
      'div[class*="e5ceebb8"]',
      'div[class*="message-item"]',
      'div[class*="messageItem"]',
      'div[class*="chat-message"]',
      'div[class*="chatMessage"]',
      'div[class*="chat-item"]',
      // ARIA
      '[role="listitem"]',
    ],

    /** Rendered markdown area inside an assistant turn */
    markdownContent: [
      '.ds-markdown',
      'div[class*="ds-markdown"]',
      'div[class*="markdown"]',
      'div[class*="prose"]',
      'div[class*="content"]',
    ],

    /** The chat text‑input element */
    chatInput: [
      'textarea#chat-input',
      'textarea[placeholder]',
      '[contenteditable="true"][class*="input"]',
      '[contenteditable="true"]',
    ],

    /** Send‑message button */
    sendButton: [
      'button[type="submit"]',
      'button[aria-label*="发送"]',
      'button[aria-label*="Send"]',
      'div[class*="send-button"]',
      'div[class*="sendButton"]',
    ],

    /** "Stop generating" button — present only while AI is writing */
    stopButton: [
      'button[aria-label*="停止"]',
      'button[aria-label*="Stop"]',
      'button[class*="stop"]',
      'div[class*="stop-btn"]',
    ],

    /** DeepSeek "thinking" / reasoning box (to skip or mark separately) */
    thinkingBlock: [
      'div[class*="think"]',
      'div[class*="reasoning"]',
      'details[class*="think"]',
    ],
  };

  // ============================================================
  // PRESET PROMPTS  (feature 2)
  // ============================================================

  const PROMPTS = {
    restate: `请将我们整个对话的所有内容重新整理为一篇**完整且详细**的 Markdown 文档。

要求：
1. 保留所有重要细节、数据、代码片段和具体步骤，不得遗漏
2. 使用规范的 Markdown 格式（标题层级、有序/无序列表、代码块、表格、加粗、斜体等）
3. 按逻辑顺序组织内容，不仅仅是按时间顺序
4. 在文档开头加一段简短的背景摘要

请直接输出 Markdown 文档正文，不要附加任何额外解释。`,

    summarize: `请将我们整个对话的内容提炼为一篇**简洁清晰**的 Markdown 总结文档。

要求：
1. 只保留核心要点与主要结论，去除冗余内容
2. 使用规范的 Markdown 格式
3. 结构清晰，读者一眼可浏览全文

请直接输出 Markdown 文档正文，不要附加任何额外解释。`,

    knowledge: `请将我们对话中涉及的**所有知识点**整理为一篇结构化的 Markdown 学习文档。

要求：
1. 按主题 / 类别分组整理，使用二级标题区分
2. 每个知识点配有简明解释及必要示例
3. 标注重点与难点
4. 适合作为日后学习参考手册

请直接输出 Markdown 文档正文，不要附加任何额外解释。`,

    troubleshoot: `请将我们对话中涉及的**问题、报错与解决方案**整理为一份 Troubleshooting 指南 Markdown 文档。

要求：
1. 每个问题包含：问题描述 → 可能原因 → 解决步骤
2. 标注已验证有效的方案，区别于"可能有效"的方案
3. 在末尾补充预防措施或注意事项
4. 按问题类型分类

请直接输出 Markdown 文档正文，不要附加任何额外解释。`,

    steps: `请将我们对话中讨论的**所有可执行步骤**整理为一份操作手册 Markdown 文档。

要求：
1. 按执行先后顺序排列，使用有序列表
2. 每个步骤包含：操作说明 + 命令/代码（如有）+ 预期结果
3. 在开头列出前置条件与依赖项
4. 标注关键步骤与风险点

请直接输出 Markdown 文档正文，不要附加任何额外解释。`,

    brainstorm: `请将我们对话中的 **Brainstorm 内容**整理为一篇完整的 Markdown 文档。

要求：
1. **不得遗漏任何已达成共识的想法（agreed ideas）**，这是最高优先级
2. 明确区分：✅ 已达成共识的想法 vs 💡 待讨论的想法
3. 按主题或优先级归类整理
4. 保留有价值的发散性思维与创意细节
5. 在末尾列出后续行动项（如有）

请直接输出 Markdown 文档正文，不要附加任何额外解释。`,
  };

  // ============================================================
  // UTILITY HELPERS
  // ============================================================

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Try each selector in order; return first matching element or null */
  function trySelectors(parent, selectorList) {
    for (const sel of selectorList) {
      try {
        const el = parent.querySelector(sel);
        if (el) return el;
      } catch (_) { /* invalid selector in this browser — skip */ }
    }
    return null;
  }

  /** Try each selector; return NodeList of all matches from first hit */
  function trySelectorsAll(parent, selectorList) {
    for (const sel of selectorList) {
      try {
        const els = parent.querySelectorAll(sel);
        if (els.length > 0) return Array.from(els);
      } catch (_) { /* skip */ }
    }
    return [];
  }

  function collectSelectorMatches(parent, selectorList) {
    const seen = new Set();
    const results = [];

    for (const sel of selectorList) {
      try {
        const els = parent.querySelectorAll(sel);
        for (const el of els) {
          if (!seen.has(el)) {
            seen.add(el);
            results.push(el);
          }
        }
      } catch (_) { /* skip */ }
    }

    return results;
  }

  /** Post a progress string back to the popup (best-effort) */
  function progress(msg) {
    try {
      browser.runtime.sendMessage({ type: 'progress', message: msg });
    } catch (_) { /* popup may be closed */ }
  }

  // ============================================================
  // HTML → MARKDOWN CONVERTER
  // ============================================================

  /**
   * Recursively converts an HTML subtree to Markdown text.
   * @param {Node} node
   * @param {object} ctx  — carries list depth / type across recursion
   * @returns {string}
   */
  function nodeToMd(node, ctx = { listDepth: 0, listType: null, olIdx: 1, inPre: false }) {
    // ---- Text node ----
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.textContent;
      if (ctx.inPre) return txt;
      // Collapse whitespace in normal flow; preserve intentional spaces.
      return txt.replace(/\s+/g, ' ');
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();

    // ---- Invisible / utility elements ----
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return '';

    // Skip copy-buttons, toolbars, svg icons embedded in content
    if (tag === 'button' || tag === 'svg' || tag === 'script' || tag === 'style') return '';
    if (node.matches('[class*="copy"]', '[class*="toolbar"]', '[class*="action-bar"]',
                      '[class*="actions"]', '[aria-hidden="true"]')) return '';

    // Helper: render all children
    const kids = (overrideCtx) => {
      const c = overrideCtx ?? ctx;
      return Array.from(node.childNodes).map((ch) => nodeToMd(ch, c)).join('');
    };

    // ---- Block elements ----
    if (tag === 'h1') return `\n# ${kids().trim()}\n\n`;
    if (tag === 'h2') return `\n## ${kids().trim()}\n\n`;
    if (tag === 'h3') return `\n### ${kids().trim()}\n\n`;
    if (tag === 'h4') return `\n#### ${kids().trim()}\n\n`;
    if (tag === 'h5') return `\n##### ${kids().trim()}\n\n`;
    if (tag === 'h6') return `\n###### ${kids().trim()}\n\n`;

    if (tag === 'p') {
      const c = kids().trim();
      return c ? `${c}\n\n` : '';
    }

    if (tag === 'hr') return '\n---\n\n';
    if (tag === 'br') return '\n';

    // ---- Inline formatting ----
    if (tag === 'strong' || tag === 'b') {
      const c = kids().trim();
      return c ? `**${c}**` : '';
    }
    if (tag === 'em' || tag === 'i') {
      const c = kids().trim();
      return c ? `*${c}*` : '';
    }
    if (tag === 'del' || tag === 's' || tag === 'strike') {
      const c = kids().trim();
      return c ? `~~${c}~~` : '';
    }

    // ---- Code ----
    if (tag === 'code') {
      // Inside a <pre> block: return raw text (pre handles the fence)
      if (ctx.inPre || node.closest('pre')) return node.textContent;
      return `\`${node.textContent}\``;
    }

    if (tag === 'pre') {
      const codeEl = node.querySelector('code');
      // Language from class like "language-python" or "hljs python"
      const cls   = (codeEl?.className || node.className || '');
      const lang  = (cls.match(/(?:language-|hljs\s+)(\w+)/) || [])[1] || '';
      const code  = (codeEl || node).textContent;
      return `\n\`\`\`${lang}\n${code}\n\`\`\`\n\n`;
    }

    // ---- Blockquote ----
    if (tag === 'blockquote') {
      const c = kids().trim();
      return c.split('\n').map((l) => `> ${l}`).join('\n') + '\n\n';
    }

    // ---- Lists ----
    if (tag === 'ul') {
      const newCtx = { ...ctx, listDepth: ctx.listDepth + 1, listType: 'ul' };
      const c = Array.from(node.childNodes).map((ch) => nodeToMd(ch, newCtx)).join('');
      return c + (ctx.listDepth === 0 ? '\n' : '');
    }

    if (tag === 'ol') {
      let counter = 1;
      const newCtx = { ...ctx, listDepth: ctx.listDepth + 1, listType: 'ol', olIdx: 1 };
      const c = Array.from(node.childNodes).map((ch) => {
        if (ch.tagName?.toLowerCase() === 'li') {
          newCtx.olIdx = counter++;
        }
        return nodeToMd(ch, newCtx);
      }).join('');
      return c + (ctx.listDepth === 0 ? '\n' : '');
    }

    if (tag === 'li') {
      const indent  = '  '.repeat(Math.max(0, ctx.listDepth - 1));
      const bullet  = ctx.listType === 'ol' ? `${ctx.olIdx}.` : '-';
      let inlineText = '';
      let nestedMd   = '';

      for (const ch of node.childNodes) {
        const childTag = ch.tagName?.toLowerCase();
        if (childTag === 'ul' || childTag === 'ol') {
          nestedMd += nodeToMd(ch, ctx);
        } else {
          inlineText += nodeToMd(ch, { ...ctx, listType: null });
        }
      }
      return `${indent}${bullet} ${inlineText.trim()}\n${nestedMd}`;
    }

    // ---- Table ----
    if (tag === 'table') return tableToMd(node) + '\n\n';

    // ---- Link / Image ----
    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      const c    = kids().trim();
      if (!c) return href;
      if (!href || href === c) return c;
      return `[${c}](${href})`;
    }

    if (tag === 'img') {
      const alt = node.getAttribute('alt') || '';
      const src = node.getAttribute('src') || '';
      return src ? `![${alt}](${src})` : '';
    }

    // ---- Default: recurse ----
    return kids();
  }

  /** Convert an HTML <table> element to a GFM markdown table string */
  function tableToMd(table) {
    const rows = Array.from(table.querySelectorAll('tr'));
    if (!rows.length) return '';

    const data = rows.map((row) =>
      Array.from(row.querySelectorAll('th, td')).map((cell) =>
        cell.textContent.replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim() || ' '
      )
    );
    if (!data.length) return '';

    const colCount = Math.max(...data.map((r) => r.length));
    const pad = (row) => {
      while (row.length < colCount) row.push(' ');
      return `| ${row.join(' | ')} |`;
    };

    return [
      pad(data[0]),
      `| ${Array(colCount).fill('---').join(' | ')} |`,
      ...data.slice(1).map(pad),
    ].join('\n');
  }

  /** Convert an element's rendered content to clean Markdown */
  function elementToMarkdown(el) {
    const raw = nodeToMd(el);
    // Collapse triple+ newlines to double, trim leading/trailing whitespace
    return raw.replace(/\n{3,}/g, '\n\n').trim();
  }

  // ============================================================
  // DEEPSEEK DOM HELPERS
  // ============================================================

  function getClassNameString(el) {
    return typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '');
  }

  function getElementText(el) {
    return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function isVisibleElement(el) {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  function isUiChrome(el) {
    return Boolean(
      el.closest('header, footer, nav, form, aside, dialog, [role="dialog"]') ||
      el.closest('[class*="footer"], [class*="header"], [class*="toolbar"], [class*="sidebar"]')
    );
  }

  function compareDomOrder(a, b) {
    if (a === b) return 0;
    const pos = a.compareDocumentPosition(b);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  }

  function pruneNestedElements(elements) {
    const unique = Array.from(new Set(elements));
    return unique.filter((el) =>
      !unique.some((other) => other !== el && other.contains(el))
    );
  }

  function normalizeContentCandidates(elements) {
    return pruneNestedElements(elements)
      .filter((el) => el && el.nodeType === Node.ELEMENT_NODE)
      .filter((el) => isVisibleElement(el))
      .filter((el) => !isUiChrome(el))
      .filter((el) => getElementText(el).length >= 20)
      .sort(compareDomOrder);
  }

  function normalizeMessageCandidates(elements, container) {
    return normalizeContentCandidates(elements)
      .filter((el) => el !== container)
      .filter((el) => getElementText(el).length >= 6);
  }

  function getMarkdownBlocks(root) {
    return normalizeContentCandidates(collectSelectorMatches(root, SEL.markdownContent));
  }

  /** Find the main scrollable chat container */
  function getChatContainer() {
    const candidates = collectChatContainerCandidates();
    return candidates[0]?.element || document.body;
  }

  function scoreChatContainerCandidate(el) {
    const textLength = getElementText(el).length;
    const markdownCount = getMarkdownBlocks(el).length;
    const messageHintCount = collectSelectorMatches(el, SEL.messageItem).length;
    const hasInput = Boolean(trySelectors(el, SEL.chatInput));
    const scrollable = el.scrollHeight > el.clientHeight + 80;

    let score = 0;
    score += Math.min(markdownCount, 80) * 18;
    score += Math.min(messageHintCount, 80) * 8;
    score += Math.min(Math.floor(textLength / 400), 40);

    if (scrollable) score += 35;
    if (el.scrollHeight > window.innerHeight * 1.5) score += 15;
    if (hasInput) score -= 35;
    if (el === document.body) score -= 120;
    if (el.tagName.toLowerCase() === 'main') score -= 40;
    if (isUiChrome(el)) score -= 80;

    return score;
  }

  function collectChatContainerCandidates() {
    const candidates = [];
    const seen = new Set();

    function addCandidate(el, source) {
      if (!el || seen.has(el)) return;
      seen.add(el);
      candidates.push({
        source,
        element: el,
        score: scoreChatContainerCandidate(el),
      });
    }

    for (const sel of SEL.chatScroll) {
      let matches = [];
      try {
        matches = Array.from(document.querySelectorAll(sel));
      } catch (_) {
        continue;
      }
      matches.forEach((el) => addCandidate(el, sel));
    }

    document.querySelectorAll('*').forEach((el) => {
      const s = window.getComputedStyle(el);
      if (s.overflowY !== 'auto' && s.overflowY !== 'scroll') return;
      if (el.clientHeight < 200) return;
      if (el.scrollHeight <= el.clientHeight + 80) return;
      addCandidate(el, '__scrollable__');
    });

    for (const block of getMarkdownBlocks(document)) {
      let current = block.parentElement;
      let depth = 0;
      while (current && current !== document.body && depth < 7) {
        addCandidate(current, '__markdown_ancestor__');
        current = current.parentElement;
        depth += 1;
      }
    }

    const main = document.querySelector('main');
    if (main) addCandidate(main, 'main');
    addCandidate(document.body, 'body');

    return candidates.sort((a, b) => b.score - a.score);
  }

  function makeElementSignature(el) {
    return [
      el.tagName.toLowerCase(),
      getClassNameString(el).slice(0, 80),
      getElementText(el).slice(0, 80),
    ].join('|');
  }

  function makeCandidateSetSignature(elements) {
    if (elements.length === 0) return 'empty';
    return `${elements.length}:${makeElementSignature(elements[0])}:${makeElementSignature(elements[elements.length - 1])}`;
  }

  function inferMessageCandidateSets(container) {
    const candidateSets = [];

    for (const block of getMarkdownBlocks(container).slice(0, 60)) {
      let current = block;
      let depth = 0;

      while (current && current !== container && depth < 7) {
        const parent = current.parentElement;
        if (!parent || parent === document.body) break;

        const siblings = normalizeMessageCandidates(Array.from(parent.children), parent);
        if (siblings.length >= 3) {
          candidateSets.push({
            source: `__inferred_children__:${parent.tagName.toLowerCase()}`,
            elements: siblings,
            score: scoreMessageCandidates(siblings) + 30,
          });
        }

        current = parent;
        depth += 1;
      }
    }

    return candidateSets;
  }

  function collectMessageCandidateSets(container) {
    const candidateSets = [];
    const seen = new Set();

    function addCandidateSet(source, elements, scoreBias = 0) {
      const normalized = normalizeMessageCandidates(elements, container);
      if (normalized.length === 0) return;

      const signature = makeCandidateSetSignature(normalized);
      if (seen.has(signature)) return;
      seen.add(signature);

      candidateSets.push({
        source,
        elements: normalized,
        score: scoreMessageCandidates(normalized) + scoreBias,
      });
    }

    for (const sel of SEL.messageItem) {
      let matches = [];
      try {
        matches = Array.from(container.querySelectorAll(sel));
      } catch (_) {
        continue;
      }
      addCandidateSet(sel, matches);
    }

    addCandidateSet('__container_children__', Array.from(container.children), 10);

    for (const candidate of inferMessageCandidateSets(container)) {
      addCandidateSet(candidate.source, candidate.elements, 20);
    }

    return candidateSets.sort((a, b) => b.score - a.score);
  }

  function scoreMessageCandidates(elements) {
    if (elements.length === 0) return Number.NEGATIVE_INFINITY;

    let assistantCount = 0;
    let userCount = 0;
    let longCount = 0;

    for (const el of elements) {
      const role = detectRole(el);
      if (role === 'assistant' || trySelectors(el, SEL.markdownContent)) assistantCount += 1;
      if (role === 'user') userCount += 1;
      if (getElementText(el).length >= 20) longCount += 1;
    }

    let score = 0;
    score += Math.min(elements.length, 120) * 5;
    score += Math.min(longCount, 120) * 2;

    if (assistantCount > 0) score += 20;
    if (userCount > 0) score += 20;
    if (assistantCount > 0 && userCount > 0) score += 40;

    if (elements.length < 3) score -= 80;
    if (elements.length > 250) score -= (elements.length - 250) * 2;

    return score;
  }

  function matchesSelectorList(el, selectorList) {
    return selectorList.some((sel) => {
      try {
        return el.matches(sel);
      } catch (_) {
        return false;
      }
    });
  }

  function isThinkingElement(el) {
    return matchesSelectorList(el, SEL.thinkingBlock) ||
      /think|reasoning/i.test(getClassNameString(el));
  }

  function getAssistantContentCandidates(root, useVisibleFilter = true) {
    const rawBlocks = collectSelectorMatches(root, SEL.markdownContent);
    const blocks = useVisibleFilter ? normalizeContentCandidates(rawBlocks) : pruneNestedElements(rawBlocks);

    return blocks.filter((el) => !isThinkingElement(el));
  }

  function getAssistantContentRoot(root, useVisibleFilter = true) {
    const markdownBlocks = getAssistantContentCandidates(root, useVisibleFilter);
    const exactMain = markdownBlocks.find((el) =>
      /ds-assistant-message-main-content/.test(getClassNameString(el))
    );

    return exactMain || markdownBlocks[0] || null;
  }

  function getMessageElements(container, includeDebug = false) {
    const candidateSets = collectMessageCandidateSets(container);
    const best = candidateSets[0] || null;

    if (best) {
      progress(`识别到 ${best.elements.length} 条消息候选（${best.source}）`);
    }

    if (!includeDebug) {
      return best ? best.elements : [];
    }

    return {
      elements: best ? best.elements : [],
      best,
      candidateSets,
    };
  }

  /**
   * Detect whether a message element is from the user or the assistant.
   * Returns 'user' | 'assistant' | 'unknown'.
   */
  function detectRole(el) {
    // --- 1. Class-name hints ---
    const cls = getClassNameString(el);
    if (/user|human/i.test(cls))            return 'user';
    if (/assistant|bot|deepseek/i.test(cls)) return 'assistant';

    // --- 2. Inner class-name hints (grandchildren) ---
    if (el.querySelector('[class*="user-message"], [class*="userMessage"], [class*="human"]'))
      return 'user';
    if (el.querySelector('[class*="assistant"], .ds-markdown, [class*="markdown"], [class*="prose"]'))
      return 'assistant';

    // --- 3. Visual alignment heuristic ---
    // DeepSeek user bubbles are right-aligned (flex justify-end)
    const checkAlign = (e) => {
      const s = window.getComputedStyle(e);
      return s.justifyContent === 'flex-end' ||
             s.justifyContent === 'right'    ||
             s.textAlign      === 'right'    ||
             s.marginLeft     === 'auto';
    };
    if (checkAlign(el)) return 'user';
    for (const child of el.children) {
      if (checkAlign(child)) return 'user';
    }

    // --- 4. Content heuristic ---
    // If it has semantic markdown elements it's almost certainly assistant
    if (el.querySelector('pre, code, table, blockquote')) return 'assistant';

    if (getAssistantContentRoot(el)) return 'assistant';

    if (getElementText(el).length > 0) return 'user';

    return 'unknown';
  }

  function sanitizeUserMessageText(text) {
    return text
      .replace(/\s+\d+\s*\/\s*\d+\s*$/, '')
      .trim();
  }

  function isNoiseMessage(text) {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized) return true;

    return /内容由 AI 生成，请仔细甄别/.test(normalized) ||
      normalized === '深度思考';
  }

  /** Extract markdown text from a single message element */
  function extractMessageContent(el, role) {
    const clone = el.cloneNode(true);

    if (role === 'user') {
      // User messages are plain text — find the deepest non-empty text node
      // Try known content wrappers first
      for (const sel of ['[class*="text"]', '[class*="content"]', 'p']) {
        const inner = clone.querySelector(sel);
        if (inner?.textContent?.trim()) return sanitizeUserMessageText(inner.textContent);
      }
      return sanitizeUserMessageText(clone.textContent);
    }

    collectSelectorMatches(clone, SEL.thinkingBlock).forEach((node) => node.remove());

    // Assistant message: find the rendered markdown container
    let contentEl = getAssistantContentRoot(clone, false);

    const contentRoot = contentEl || clone;

    // Remove copy-button / toolbar overlays from code blocks
    contentRoot.querySelectorAll('button, [class*="copy"], [class*="toolbar"], [class*="code-header"]')
         .forEach((n) => n.remove());

    return elementToMarkdown(contentRoot);
  }

  function buildMessageRecord(el) {
    const detectedRole = detectRole(el);
    const role = detectedRole === 'unknown' ? 'assistant' : detectedRole;
    const content = extractMessageContent(el, role).trim();

    if (content.length <= 2 || isNoiseMessage(content)) {
      return null;
    }

    return { role, content };
  }

  function getMessageDedupKey(message) {
    const normalized = message.content.replace(/\s+/g, ' ').trim();
    return `${message.role}:${normalized.length}:${normalized.slice(0, 120)}:${normalized.slice(-120)}`;
  }

  // ============================================================
  // SCROLLING — ensure all messages are rendered in the DOM
  // ============================================================

  /**
   * Slowly scroll the container from top to bottom, pausing to let
   * React render any virtualized / lazy content.
   */
  async function scrollToLoadAll(container) {
    progress('滚动加载全部消息...');

    // Save original scroll position
    const origTop = container.scrollTop;

    // 1. Scroll to absolute top (might load older messages)
    container.scrollTop = 0;
    await sleep(CFG.scrollPause);

    // 2. Creep upward in case older history loads above
    for (let i = 0; i < 10; i++) {
      if (container.scrollTop === 0) break;
      container.scrollTop = Math.max(0, container.scrollTop - CFG.scrollStep * 2);
      await sleep(CFG.scrollPause);
    }
    container.scrollTop = 0;
    await sleep(CFG.scrollPause);

    // 3. Scroll down through the entire conversation
    let lastHeight = container.scrollHeight;
    while (container.scrollTop + container.clientHeight < container.scrollHeight - 5) {
      container.scrollTop += CFG.scrollStep;
      await sleep(CFG.scrollPause * 0.5);

      // If new content loaded, slow down
      if (container.scrollHeight !== lastHeight) {
        lastHeight = container.scrollHeight;
        await sleep(CFG.scrollPause);
      }
    }

    // 4. Force render of last chunk
    container.scrollTop = container.scrollHeight;
    await sleep(CFG.scrollPause);

    // 5. Return to top to start extraction
    container.scrollTop = 0;
    await sleep(CFG.scrollPause);
  }

  async function collectMessagesByScrolling(container) {
    progress('滚动提取消息...');

    const origTop = container.scrollTop;
    const messages = [];
    const seen = new Set();
    const stepSize = Math.max(220, Math.min(CFG.scrollStep, Math.floor(container.clientHeight * 0.6)));

    const captureVisibleMessages = () => {
      const msgEls = getMessageElements(container);
      for (const el of msgEls) {
        const record = buildMessageRecord(el);
        if (!record) continue;

        const key = getMessageDedupKey(record);
        if (seen.has(key)) continue;

        seen.add(key);
        messages.push(record);
      }
    };

    container.scrollTop = 0;
    await sleep(CFG.scrollPause);
    captureVisibleMessages();

    let lastTop = -1;
    let stagnantCount = 0;
    let iterations = 0;

    while (container.scrollTop + container.clientHeight < container.scrollHeight - 5) {
      const nextTop = Math.min(
        container.scrollTop + stepSize,
        Math.max(0, container.scrollHeight - container.clientHeight)
      );

      if (nextTop === container.scrollTop) break;

      container.scrollTop = nextTop;
      await sleep(CFG.scrollPause * 0.75);
      captureVisibleMessages();

      iterations += 1;
      if (iterations % 4 === 0) {
        progress(`滚动提取中... 已收集 ${messages.length} 条消息`);
      }

      if (container.scrollTop === lastTop) {
        stagnantCount += 1;
        if (stagnantCount >= 3) break;
      } else {
        stagnantCount = 0;
      }

      lastTop = container.scrollTop;
    }

    container.scrollTop = origTop;
    await sleep(CFG.scrollPause * 0.5);

    return messages;
  }

  // ============================================================
  // MESSAGE EXTRACTION
  // ============================================================

  /**
   * Scroll through the chat and return an array of
   * { role: 'user'|'assistant', content: string } objects.
   */
  async function getAllMessages() {
    const container = getChatContainer();
    if (!container) throw new Error('找不到聊天容器，请确认您在 DeepSeek 聊天页面。');

    const messages = await collectMessagesByScrolling(container);

    if (messages.length === 0) {
      throw new Error('未找到聊天消息元素。DeepSeek 可能更新了页面结构，请检查 content.js 中的 SEL.messageItem 选择器。');
    }

    return messages;
  }

  // ============================================================
  // LAST ASSISTANT MESSAGE
  // ============================================================

  function getLastAssistantMessage() {
    const container = getChatContainer();

    if (container) {
      const messageEls = getMessageElements(container);
      const assistantEls = messageEls.filter((el) => detectRole(el) !== 'user');
      if (assistantEls.length > 0) {
        return extractMessageContent(assistantEls[assistantEls.length - 1], 'assistant');
      }
    }

    // Fallback: look for visible substantive markdown blocks
    const candidates = SEL.markdownContent
      .flatMap((sel) => {
        try {
          return Array.from(document.querySelectorAll(sel));
        } catch (_) {
          return [];
        }
      })
      .filter((el, index, arr) => arr.indexOf(el) === index)
      .filter((el) => isVisibleElement(el))
      .filter((el) => !isUiChrome(el))
      .filter((el) => getElementText(el).length >= 20)
      .sort(compareDomOrder);

    if (candidates.length === 0) {
      throw new Error('找不到 DeepSeek 的回答内容。');
    }

    const last  = candidates[candidates.length - 1];
    const clone = last.cloneNode(true);

    // Clean up copy buttons / toolbars
    clone.querySelectorAll('button, [class*="copy"], [class*="toolbar"], [class*="code-header"]')
         .forEach((n) => n.remove());

    return elementToMarkdown(clone);
  }

  // ============================================================
  // PROMPT INJECTION  (feature 2)
  // ============================================================

  /**
   * Type `text` into the chat input and click Send (or press Enter).
   * Then wait for DeepSeek to finish generating its response.
   */
  async function sendPromptAndWait(text) {
    // --- Find the input ---
    let inputEl = trySelectors(document, SEL.chatInput);
    if (!inputEl) throw new Error('找不到聊天输入框。');

    progress('输入提示词...');
    inputEl.focus();
    await sleep(300);

    // React-compatible value injection
    if (inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT') {
      const proto  = Object.getPrototypeOf(inputEl);
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(inputEl, text);
      } else {
        inputEl.value = text;
      }
      inputEl.dispatchEvent(new Event('input',  { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      // contenteditable
      inputEl.textContent = '';
      document.execCommand('insertText', false, text);
      inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }

    await sleep(400);

    // --- Click Send ---
    let sent = false;
    const sendBtn = trySelectors(document, SEL.sendButton);
    if (sendBtn && !sendBtn.disabled) {
      sendBtn.click();
      sent = true;
    }
    if (!sent) {
      // Fallback: press Enter
      inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      inputEl.dispatchEvent(new KeyboardEvent('keyup',   { key: 'Enter', bubbles: true }));
    }

    progress('等待 DeepSeek 响应...');
    await sleep(1500);

    // --- Wait for generation to complete ---
    const deadline = Date.now() + CFG.responseTimeout;
    let generatingStarted = false;

    while (Date.now() < deadline) {
      const stopBtn = trySelectors(document, SEL.stopButton);

      if (stopBtn && !generatingStarted) {
        generatingStarted = true;
        progress('DeepSeek 正在生成响应...');
      }

      if (!stopBtn && generatingStarted) {
        // Stop button vanished → generation complete
        await sleep(800);
        progress('生成完毕，正在提取内容...');
        return;
      }

      await sleep(CFG.pollInterval);
    }

    // Timed out — try anyway
    progress('等待超时，尝试提取当前内容...');
  }

  // ============================================================
  // DOWNLOAD HELPER
  // ============================================================

  function downloadMarkdown(content, filename) {
    // BOM + UTF-8 so Windows Notepad renders CJK correctly
    const blob = new Blob(['\uFEFF' + content], { type: 'text/markdown;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  function downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  function openExternalUri(uri) {
    const anchor = document.createElement('a');
    anchor.href = uri;
    anchor.rel = 'noreferrer noopener';
    anchor.target = '_blank';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    setTimeout(() => {
      document.body.removeChild(anchor);
    }, 200);
  }

  function buildObsidianNotePath(filename) {
    return `${OBSIDIAN.downloadDir}/${filename}`;
  }

  function splitTextForObsidian(content, maxChunkSize = 3000) {
    const normalized = content.replace(/\r\n/g, '\n');
    const paragraphs = normalized.split(/\n{2,}/);
    const chunks = [];
    let current = '';

    const flush = () => {
      if (current) {
        chunks.push(current);
        current = '';
      }
    };

    for (const paragraph of paragraphs) {
      if (!paragraph) continue;

      if (paragraph.length > maxChunkSize) {
        flush();
        let lineChunk = '';

        for (const line of paragraph.split('\n')) {
          const pieces = line.length > maxChunkSize
            ? line.match(new RegExp(`.{1,${maxChunkSize}}`, 'g')) || [line]
            : [line];

          for (const piece of pieces) {
            const candidate = lineChunk ? `${lineChunk}\n${piece}` : piece;
            if (candidate.length > maxChunkSize) {
              if (lineChunk) {
                chunks.push(lineChunk);
                lineChunk = piece;
              } else {
                chunks.push(piece);
              }
            } else {
              lineChunk = candidate;
            }
          }
        }

        if (lineChunk) {
          chunks.push(lineChunk);
        }
        continue;
      }

      const candidate = current ? `${current}\n\n${paragraph}` : paragraph;
      if (candidate.length > maxChunkSize) {
        flush();
        current = paragraph;
      } else {
        current = candidate;
      }
    }

    flush();
    return chunks.length > 0 ? chunks : [normalized];
  }

  function buildObsidianWriteUris(notePath, content, jumpToObsidian) {
    const chunks = splitTextForObsidian(content);
    const encodedVault = encodeURIComponent(OBSIDIAN.vaultName);
    const encodedFile = encodeURIComponent(notePath);

    const writeUris = chunks.map((chunk, index) => {
      const params = [`vault=${encodedVault}`, `file=${encodedFile}`];

      if (index > 0) {
        params.push('append=1');
      }

      params.push(`content=${encodeURIComponent(chunk)}`);
      params.push('silent=1');

      return `obsidian://new?${params.join('&')}`;
    });

    if (jumpToObsidian) {
      writeUris.push(`obsidian://open?vault=${encodedVault}&file=${encodedFile}&paneType=tab`);
    }

    return {
      uris: writeUris,
      chunkCount: chunks.length,
    };
  }

  function getChatTitle() {
    const candidates = [
      document.querySelector('h1'),
      document.querySelector('[class*="title"]'),
      document.querySelector('[class*="chat-title"]'),
      document.querySelector('[class*="conversation-title"]'),
    ];
    
    for (const el of candidates) {
      if (el && el.textContent?.trim()) {
        return el.textContent.trim().slice(0, 100).replace(/[/\\:*?"<>|]/g, '_');
      }
    }
    
    return 'deepseek-chat';
  }

  function makeFilename(prefix, ext = 'md') {
    const title = getChatTitle();
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    return `${title}-deepseek-${ts}.${ext}`;
  }

  // ============================================================
  // MARKDOWN DOCUMENT FORMATTERS
  // ============================================================

  function formatConversation(messages) {
    const lines = [];
    lines.push('# DeepSeek 对话记录\n');
    lines.push(`*导出时间：${new Date().toLocaleString('zh-CN')}*\n`);
    lines.push('---\n');

    for (const msg of messages) {
      if (msg.role === 'user') {
        lines.push('## 💬 用户\n');
        lines.push(msg.content);
        lines.push('\n\n---\n');
      } else {
        lines.push('## 🤖 DeepSeek\n');
        lines.push(msg.content);
        lines.push('\n\n---\n');
      }
    }

    return lines.join('\n');
  }

  function fillPromptInput(text) {
    let inputEl = trySelectors(document, SEL.chatInput);
    if (!inputEl) throw new Error('找不到聊天输入框。');

    inputEl.focus();

    if (inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT') {
      const proto  = Object.getPrototypeOf(inputEl);
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(inputEl, text);
      } else {
        inputEl.value = text;
      }
      inputEl.dispatchEvent(new Event('input',  { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      inputEl.textContent = '';
      document.execCommand('insertText', false, text);
      inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }

    return inputEl;
  }

  function describeElement(el) {
    if (!el) return null;

    const rect = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      className: getClassNameString(el).slice(0, 200),
      textSample: getElementText(el).slice(0, 200),
      childCount: el.children.length,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      top: Math.round(rect.top),
      height: Math.round(rect.height),
    };
  }

  function buildExtractionDiagnostics() {
    const containerCandidates = collectChatContainerCandidates().slice(0, 8);
    const chosenContainer = containerCandidates[0] || null;
    const messageDebug = chosenContainer
      ? getMessageElements(chosenContainer.element, true)
      : { elements: [], best: null, candidateSets: [] };

    return {
      buildId: BUILD_ID,
      url: window.location.href,
      title: document.title,
      exportedAt: new Date().toISOString(),
      chosenContainer: chosenContainer ? {
        source: chosenContainer.source,
        score: chosenContainer.score,
        element: describeElement(chosenContainer.element),
      } : null,
      containerCandidates: containerCandidates.map((candidate) => ({
        source: candidate.source,
        score: candidate.score,
        element: describeElement(candidate.element),
      })),
      chosenMessageSet: messageDebug.best ? {
        source: messageDebug.best.source,
        score: messageDebug.best.score,
        count: messageDebug.best.elements.length,
        samples: messageDebug.best.elements.slice(0, 5).map((el, index) => ({
          index: index + 1,
          role: detectRole(el),
          element: describeElement(el),
        })),
      } : null,
      messageCandidateSets: messageDebug.candidateSets.slice(0, 8).map((candidate) => ({
        source: candidate.source,
        score: candidate.score,
        count: candidate.elements.length,
        samples: candidate.elements.slice(0, 3).map((el, index) => ({
          index: index + 1,
          role: detectRole(el),
          element: describeElement(el),
        })),
      })),
      markdownBlocks: getMarkdownBlocks(chosenContainer?.element || document)
        .slice(0, 8)
        .map((el, index) => ({
          index: index + 1,
          element: describeElement(el),
        })),
    };
  }

  async function exportMarkdown(content, filename, destination = 'download', jumpToObsidian = false) {
    if (destination === 'obsidian') {
      const notePath = buildObsidianNotePath(filename);
      const exportTarget = buildObsidianWriteUris(notePath, content, jumpToObsidian);

      for (const uri of exportTarget.uris) {
        openExternalUri(uri);
        await sleep(120);
      }

      return {
        summary: jumpToObsidian
          ? `已导入 Obsidian 并跳转：${notePath}`
          : `已导入 Obsidian：${notePath}`,
        chunkCount: exportTarget.chunkCount,
      };
    }

    downloadMarkdown(content, filename);
    return {
      summary: `已下载 Markdown：${filename}`,
    };
  }

  // ============================================================
  // ACTION HANDLERS
  // ============================================================

  function serializeError(err) {
    if (err instanceof Error) {
      return {
        message: err.message || String(err),
        stack: err.stack || '',
        name: err.name || 'Error',
      };
    }

    return {
      message: String(err || '未知错误'),
      stack: '',
      name: typeof err,
    };
  }

  const actions = {

    /** Feature 1: export entire conversation */
    async exportConversation({ destination = 'download', jumpToObsidian = false } = {}) {
      const messages = await getAllMessages();
      if (messages.length === 0) throw new Error('消息列表为空。');
      const md = formatConversation(messages);
      const filename = makeFilename();
      const result = await exportMarkdown(md, filename, destination, jumpToObsidian);
      return { messageCount: messages.length, ...result };
    },

    /** Feature 2: send a preset prompt, wait for response, download it */
    async exportWithPrompt({ promptKey, destination = 'download', jumpToObsidian = false } = {}) {
      const promptText = PROMPTS[promptKey];
      if (!promptText) throw new Error(`未知提示词 key: "${promptKey}"`);

      await sendPromptAndWait(promptText);

      await sleep(500);
      const content = getLastAssistantMessage();
      const filename = makeFilename();
      return exportMarkdown(content, filename, destination, jumpToObsidian);
    },

    /** Feature 3: download only the last assistant response */
    async exportLastResponse({ destination = 'download', jumpToObsidian = false } = {}) {
      progress('提取最后一条回答...');
      const content = getLastAssistantMessage();
      const filename = makeFilename();
      return exportMarkdown(content, filename, destination, jumpToObsidian);
    },

    /** Feature 1b: fill the prompt input only, without sending */
    async previewPrompt({ promptKey }) {
      const promptText = PROMPTS[promptKey];
      if (!promptText) throw new Error(`未知提示词 key: "${promptKey}"`);

      fillPromptInput(promptText);
      return {
        summary: '提示词已填入输入框，可手动预览或修改后再发送',
      };
    },

    async debugExtraction() {
      progress('收集诊断信息...');
      const diagnostics = buildExtractionDiagnostics();
      downloadJson(diagnostics, makeFilename('deepseek-diagnostic', 'json'));
      return {
        summary: `诊断信息已导出。容器候选 ${diagnostics.containerCandidates.length} 组，消息候选 ${diagnostics.messageCandidateSets.length} 组。`,
      };
    },
  };

  // ============================================================
  // LISTEN FOR POPUP MESSAGES
  // ============================================================

  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const { action, ...params } = message;
    if (!actions[action]) return false;

    (async () => {
      try {
        const result = await actions[action](params);
        sendResponse({ success: true, ...(result || {}) });
      } catch (err) {
        const serialized = serializeError(err);
        console.error('[DS Session Downloader]', serialized, err);
        sendResponse({ success: false, error: serialized.message, errorName: serialized.name });
      }
    })();

    return true; // keep the message channel open for async sendResponse
  });

})();
