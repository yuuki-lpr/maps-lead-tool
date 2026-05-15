const apiKeyInput = document.getElementById("apiKey");
const statusEl = document.getElementById("status");

async function load() {
  const { placesApiKey } = await chrome.storage.local.get("placesApiKey");
  apiKeyInput.value = placesApiKey || "";
}

document.getElementById("save").addEventListener("click", async () => {
  await chrome.storage.local.set({ placesApiKey: apiKeyInput.value.trim() });
  statusEl.textContent = "保存しました";
});

document.getElementById("clear").addEventListener("click", async () => {
  await chrome.storage.local.remove("placesApiKey");
  apiKeyInput.value = "";
  statusEl.textContent = "削除しました";
});

load();
