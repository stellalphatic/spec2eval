export async function requestWithRetry(send, sleep, maxRetries=2) {
  let retries = 0;
  while (true) {
    const response = await send();
    if (response.status !== 429 || retries >= maxRetries - 1) return response;
    await sleep(100 * 2 ** retries);
    retries++;
  }
}
