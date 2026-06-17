/**
 * src/services/aiService.js
 */

// ─── CONFIGURATION ────────────────────────────────────────────────────────────
const API_KEY = '3c4e550a2fmsh80029f78466de8fp1ffc52jsn7148cb83133a';
const SERVER_URL = 'http://192.168.30.75:3000';

// ─── LANGUAGE MAPS ────────────────────────────────────────────────────────────
const LANG_MAP = {
  English:  'en',
  Spanish:  'es',
  French:   'fr',
  German:   'de',
  Japanese: 'ja',
  Italian:  'it',
  Chinese:  'zh',
  Marathi:  'mr',
};

const CODE_MAP = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  ja: 'Japanese',
  it: 'Italian',
  zh: 'Chinese',
  mr: 'Marathi',
};

// ─── HELPER ───────────────────────────────────────────────────────────────────
// This helper prevents "Unexpected character <" by reading the raw text first
const handleFetchResponse = async (response) => {
  const text = await response.text();
  try {
    const data = JSON.parse(text);
    if (!response.ok) {
      throw new Error(data.error || data.message || `Server Error ${response.status}`);
    }
    return data;
  } catch (e) {
    // If we reach here, it's not JSON (likely an HTML error page from the server)
    console.error("❌ Raw Server Response (Not JSON):", text);
    throw new Error(`Server returned invalid response (Status: ${response.status})`);
  }
};

export const AIService = {

  // ─── 1. STANDARD TRANSLATION (Text-based) ───────────────────────────────────
  translateText: async (text, targetLanguage) => {
    const targetCode = LANG_MAP[targetLanguage] || 'es';

    try {
      const response = await fetch(
        'https://google-translate113.p.rapidapi.com/api/v1/translator/json',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-rapidapi-key': API_KEY,
            'x-rapidapi-host': 'google-translate113.p.rapidapi.com',
          },
          body: JSON.stringify({
            from: 'auto',
            to: targetCode,
            json: { text },
          }),
        }
      );

      const data = await handleFetchResponse(response);

      if (data?.trans?.text) {
        const detectedCode = data.from || '';
        const detectedLanguage = CODE_MAP[detectedCode] || detectedCode || 'Auto-Detected';

        return {
          detectedLanguage,
          translatedText: data.trans.text,
        };
      } else {
        throw new Error('Unexpected response format from translation API');
      }
    } catch (error) {
      console.error('❌ Translation Error:', error);
      throw error;
    }
  },

  // ─── 2. SMART PIPELINE (Detection + Correction + Translation) ────────────────
  smartTranslate: async (rawText, targetLanguage) => {
    try {
      const response = await fetch(`${SERVER_URL}/process-ai`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: rawText,
          targetLanguage: targetLanguage,
        }),
      });

      return await handleFetchResponse(response);
    } catch (error) {
      console.error('❌ Smart Translate Error:', error);
      throw error;
    }
  },

  // ─── 3. VOICE → BACKEND (Groq / Whisper) ────────────────────────────────────
  processVoiceAudio: async (audioUri, targetLanguage) => {
    try {
      if (!audioUri) throw new Error('No audio source provided');

      const formData = new FormData();
      formData.append('file', {
        uri: audioUri,
        name: 'audio.m4a',
        type: 'audio/m4a',
      });

      const response = await fetch(`${SERVER_URL}/transcribe`, {
        method: 'POST',
        body: formData,
        headers: {
          Accept: 'application/json',
        },
      });

      const data = await handleFetchResponse(response);

      if (data?.text) {
        return await AIService.translateText(data.text, targetLanguage);
      } else {
        throw new Error('No text returned from transcription backend');
      }
    } catch (error) {
      console.error('❌ Voice Processing Error:', error);
      throw error;
    }
  },

  // ─── 4. CAMERA → BACKEND (Tesseract OCR) ────────────────────────────────────
  extractTextFromCamera: async (imageUri) => {
    try {
      const formData = new FormData();
      formData.append('image', {
        uri: imageUri,
        name: 'photo.jpg',
        type: 'image/jpeg',
      });

      const response = await fetch(`${SERVER_URL}/extract-text`, {
        method: 'POST',
        body: formData,
        headers: {
          Accept: 'application/json',
        },
      });

      const data = await handleFetchResponse(response);
      return data.text;
    } catch (error) {
      console.error('❌ OCR Error:', error);
      throw error;
    }
  },
};