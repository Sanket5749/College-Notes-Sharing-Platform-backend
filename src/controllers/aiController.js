const PROVIDERS = {
  openrouter: {
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
    auth: 'bearer',
  },
};

const SYSTEM_PROMPT =
  'You are EduNotes AI, a study tutor for engineering students. Explain concepts clearly, use short examples, and help with exam prep. Prefer structured answers with headings and bullet points. If a question is outside academics, still answer helpfully and briefly.';

const fetchJson = async (url, options = {}, timeoutMs = 25000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const message =
        data?.error?.message ||
        data?.error?.status ||
        data?.message ||
        `Provider request failed (${response.status})`;
      const error = new Error(message);
      error.statusCode = response.status === 401 || response.status === 403 ? 401 : 400;
      throw error;
    }

    return data;
  } catch (error) {
    if (error.name === 'AbortError') {
      const timeoutError = new Error('The AI provider took too long to respond. Try again.');
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

const authHeaders = (provider, apiKey) => {
  const headers = { 'Content-Type': 'application/json' };
  if (provider.auth === 'bearer') {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
};

const normalizeFreeModels = (data) => {
  const list = Array.isArray(data?.data) ? data.data : [];
  return list
    .filter(
      (item) =>
        typeof item?.id === 'string' &&
        item.id.endsWith(':free') &&
        Number(item.pricing?.prompt) === 0 &&
        Number(item.pricing?.completion) === 0 &&
        Array.isArray(item.endpoints) &&
        item.endpoints.includes('/api/v1/chat/completions')
    )
    .map((item) => ({ id: item.id, name: item.name || item.id }))
    .sort((a, b) => a.id.localeCompare(b.id));
};

export const listModels = async (req, res, next) => {
  try {
    const providerId = String(req.body?.provider || '').toLowerCase();
    const apiKey = String(req.body?.apiKey || '').trim();
    const provider = PROVIDERS[providerId];

    if (!provider) {
      return res.status(400).json({
        success: false,
        message: 'Study AI only supports OpenRouter free models.',
      });
    }

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        message: 'Paste your API key to load models.',
      });
    }

    const data = await fetchJson(provider.modelsUrl, {
      method: 'GET',
      headers: authHeaders(provider, apiKey),
    });
    const models = normalizeFreeModels(data);

    if (!models.length) {
      return res.status(400).json({
        success: false,
        message: 'No OpenRouter free chat models are currently available. Try again later.',
      });
    }

    return res.status(200).json({
      success: true,
      models,
    });
  } catch (error) {
    next(error);
  }
};

export const chat = async (req, res, next) => {
  try {
    const providerId = String(req.body?.provider || '').toLowerCase();
    const apiKey = String(req.body?.apiKey || '').trim();
    const model = String(req.body?.model || '').trim();
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const provider = PROVIDERS[providerId];

    if (!provider) {
      return res.status(400).json({
        success: false,
        message: 'Study AI only supports OpenRouter free models.',
      });
    }

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        message: 'Paste your API key before chatting.',
      });
    }

    if (!model) {
      return res.status(400).json({
        success: false,
        message: 'Select a model from the list.',
      });
    }

    if (!model.endsWith(':free')) {
      return res.status(400).json({
        success: false,
        message: 'Only OpenRouter models marked free can be used in Study AI.',
      });
    }

    const cleanedMessages = messages
      .filter((message) => message && typeof message.content === 'string' && message.content.trim())
      .slice(-20)
      .map((message) => ({
        role: message.role === 'assistant' ? 'assistant' : 'user',
        content: message.content.trim().slice(0, 8000),
      }));

    if (!cleanedMessages.length) {
      return res.status(400).json({
        success: false,
        message: 'Send a message to start the conversation.',
      });
    }

    const data = await fetchJson(
      provider.chatUrl,
      {
        method: 'POST',
        headers: {
          ...authHeaders(provider, apiKey),
          'HTTP-Referer': process.env.CLIENT_URL || 'https://edunotesrcpit.vercel.app',
          'X-Title': 'EduNotes Study AI',
        },
        body: JSON.stringify({
          model,
          temperature: 0.6,
          messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...cleanedMessages],
        }),
      },
      45000
    );

    const reply = data?.choices?.[0]?.message?.content?.trim() || '';

    if (!reply) {
      return res.status(502).json({
        success: false,
        message: 'The model returned an empty reply. Try another model.',
      });
    }

    return res.status(200).json({
      success: true,
      reply,
    });
  } catch (error) {
    next(error);
  }
};
