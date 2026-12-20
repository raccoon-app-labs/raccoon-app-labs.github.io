(() => {
  const ru = /^ru\b/i.test(navigator.language);
  const el = id => document.getElementById(id);
  const code = location.hash.slice(1);
  if (!ru) {
    document.documentElement.lang = "en";
    document.title = "Hanzi Plus · Gift";
    el("message").textContent = "Open the gift in either app or enter the code under Profile → Gift Plus → Redeem a gift.";
    el("status").textContent = "Tap the code to copy it. Keep it private.";
  }
  if (!/^[2-9A-HJ-NP-Z]{16}$/.test(code)) {
    el("status").textContent = ru ? "Введи код с открытки вручную." : "Enter the code from your card manually.";
    return;
  }
  // The fragment never enters HTTP requests or store referrers. Target each package explicitly.
  el("keys").href = "intent://gift/#" + code +
    "#Intent;scheme=hanzikeys;package=com.enotessa.chinesekeys;end";
  el("keys").hidden = false;
  el("open").href = "intent://raccoonapplabs.com/gift/#" + code +
    "#Intent;scheme=https;package=com.enotessa.hanzi;end";
  el("open").hidden = false;
  el("copy").hidden = false;
  el("copy").textContent = "BLOOM-" + code.match(/.{4}/g).join("-");
  el("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      el("status").textContent = ru ? "Код скопирован" : "Code copied";
    } catch {
      el("status").textContent = ru ? "Скопируй код вручную" : "Copy the code manually";
    }
  };
})();
