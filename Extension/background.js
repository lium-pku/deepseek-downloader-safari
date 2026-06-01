/**
 * DS Session Downloader — Background Script (minimal)
 * Safari Web Extensions require a background script entry.
 */

browser.runtime.onInstalled.addListener(() => {
  console.log('[DS Session Downloader] Extension installed.');
});
