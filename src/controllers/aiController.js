const PROVIDERS = {
  groq: {
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    chatUrl: 'https://api.groq.com/openai/v1/chat/completions',
    auth: 'bearer',
  },
  openai: {
    modelsUrl: 'https://api.openai.com/v1/models',
    chatUrl: 'https://api.openai.com/v1/chat/completions',
    auth: 'bearer',
  },
  openrouter: {
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
    auth: 'bearer',
  },
  gemini: {
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    chatUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    auth: 'query',
  },
};

const SYSTEM_PROMPT =
  'You are EduNotes AI, a study tutor for engineering students. Explain concepts clearly, use short examples, and help with exam prep. Prefer structured answers with headings and bullet points. If a question is outside academics, still answer helpfully and briefly.';

const OPENAI_SKIP = /tts|whisper|dall-e|embedding|moderation|realtime|audio|transcribe|image|sora|codex|davinci|babbage|ada|canary/i;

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

const normalizeOpenAiModels = (data, providerId) => {
  const list = Array.isArray(data?.data) ? data.data : [];
  return list
    .map((item) => item.id)
    .filter(Boolean)
    .filter((id) => {
      if (providerId === 'openai') {
        return /gpt|o[1-9]|chatgpt/i.test(id) && !OPENAI_SKIP.test(id);
      }
      if (providerId === 'groq') {
        return !/whisper|tts|guard/i.test(id);
      }
      return true;
    })
    .sort((a, b) => a.localeCompare(b))
    .map((id) => ({ id, name: id }));
};

const normalizeGeminiModels = (data) => {
  const list = Array.isArray(data?.models) ? data.models : [];
  return list
    .filter((model) => Array.isArray(model.supportedGenerationMethods)
      ? model.supportedGenerationMethods.includes('generateContent')
      : true)
    .map((model) => {
      const id = String(model.name || '').replace(/^models\//, '');
      return {
        id,
        name: model.displayName || id,
      };
    })
    .filter((model) => model.id && !/embedding|aqa|imagen|veo/i.test(model.id));
};

export const listModels = async (req, res, next) => {
  try {
    const providerId = String(req.body?.provider || '').toLowerCase();
    const apiKey = String(req.body?.apiKey || '').trim();
    const provider = PROVIDERS[providerId];

    if (!provider) {
      return res.status(400).json({
        success: false,
        message: 'Choose a valid provider: Groq, OpenAI, Gemini, or OpenRouter.',
      });
    }

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        message: 'Paste your API key to load models.',
      });
    }

    let models = [];

    if (providerId === 'gemini') {
      const data = await fetchJson(`${provider.modelsUrl}?key=${encodeURIComponent(apiKey)}`);
      models = normalizeGeminiModels(data);
    } else {
      const data = await fetchJson(provider.modelsUrl, {
        method: 'GET',
        headers: authHeaders(provider, apiKey),
      });
      models = normalizeOpenAiModels(data, providerId);
    }

    if (!models.length) {
      return res.status(400).json({
        success: false,
        message: 'No chat models were returned for this key. Check the key and provider.',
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

const toGeminiContents = (messages) =>
  messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(message.content || '') }],
    }));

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
        message: 'Choose a valid provider: Groq, OpenAI, Gemini, or OpenRouter.',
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

    let reply = '';

    if (providerId === 'gemini') {
      const modelId = model.replace(/^models\//, '');
      const data = await fetchJson(
        `${provider.chatUrl}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: toGeminiContents(cleanedMessages),
          }),
        }
      );

      reply =
        data?.candidates?.[0]?.content?.parts
          ?.map((part) => part.text || '')
          .join('')
          .trim() || '';
    } else {
      const extraHeaders =
        providerId === 'openrouter'
          ? {
              'HTTP-Referer': process.env.CLIENT_URL || 'https://edunotesrcpit.vercel.app',
              'X-Title': 'EduNotes Study AI',
            }
          : {};

      const data = await fetchJson(
        provider.chatUrl,
        {
          method: 'POST',
          headers: { ...authHeaders(provider, apiKey), ...extraHeaders },
          body: JSON.stringify({
            model,
            temperature: 0.6,
            messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...cleanedMessages],
          }),
        },
        45000
      );

      reply = data?.choices?.[0]?.message?.content?.trim() || '';
    }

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
