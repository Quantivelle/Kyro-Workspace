self.addEventListener('message', async event => {
  const { file } = event.data || {};
  try {
    if (!file || typeof file.text !== 'function') throw new Error('Worker received no readable file.');
    const text = await file.text();
    self.postMessage({ ok: true, result: { name: file.name || 'selected file', type: file.type || 'text/plain', size: file.size, text } });
  } catch (error) {
    self.postMessage({ ok: false, error: error?.message || 'File could not be read.' });
  }
});
