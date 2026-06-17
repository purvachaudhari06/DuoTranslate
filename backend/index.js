import express from "express";
import multer from "multer";
import cors from "cors";
import fs from "fs";
import path from "path";
import axios from "axios";
import FormData from "form-data";
import { Groq } from "groq-sdk";
import dotenv from "dotenv";

dotenv.config();

// Ensure the uploads directory exists
if (!fs.existsSync("uploads")) fs.mkdirSync("uploads");

const app = express();
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

app.use(cors());
app.use(express.json()); // Essential for processing JSON bodies

// ─── AUDIO STORAGE ────────────────────────────────────────────────────────────
const audioStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "uploads/"),
  filename: (req, file, cb) => {
    cb(null, `audio-${Date.now()}.m4a`);
  },
});
const uploadAudio = multer({ storage: audioStorage });

// ─── IMAGE STORAGE ────────────────────────────────────────────────────────────
const imageStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "uploads/"),
  filename: (req, file, cb) => {
    cb(null, `img-${Date.now()}${path.extname(file.originalname)}`);
  },
});
const uploadImage = multer({ storage: imageStorage });

// ─── TRANSCRIBE ENDPOINT ──────────────────────────────────────────────────────
app.post("/transcribe", uploadAudio.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  try {
    const response = await groq.audio.transcriptions.create({
      file: fs.createReadStream(req.file.path),
      model: "whisper-large-v3",
    });
    fs.unlinkSync(req.file.path);
    res.json({ text: response.text });
  } catch (err) {
    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: "Transcription failed" });
  }
});

// ─── OCR ENDPOINT ─────────────────────────────────────────────────────────────
app.post("/extract-text", uploadImage.single("image"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No image uploaded" });

  try {
    const formData = new FormData();
    formData.append("apikey", process.env.OCR_SPACE_API_KEY);
    formData.append("file", fs.createReadStream(req.file.path));
    formData.append("language", "jpn"); // Set to jpn for Japanese, or 'eng'
    formData.append("isOverlayRequired", "false");

    const ocrResponse = await axios.post(
      "https://api.ocr.space/parse/image",
      formData,
      { headers: { ...formData.getHeaders() } }
    );

    fs.unlinkSync(req.file.path); 

    const result = ocrResponse.data;
    if (!result || !result.ParsedResults || result.ParsedResults.length === 0) {
      return res.status(422).json({ error: "No text found in image." });
    }

    const rawText = result.ParsedResults[0].ParsedText;

    try {
      const chatCompletion = await groq.chat.completions.create({
        messages: [
          {
            role: "system",
            content: "You are an expert OCR correction assistant. Fix typos and formatting while preserving original meaning. Return ONLY the final corrected text."
          },
          { role: "user", content: rawText }
        ],
        model: "llama-3.3-70b-versatile",
        temperature: 0.2,
      });

      const finalCorrectedText = chatCompletion.choices[0]?.message?.content || rawText;
      res.json({ text: finalCorrectedText });
    } catch (groqError) {
      res.json({ text: rawText });
    }
  } catch (err) {
    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: "OCR processing failed" });
  }
});

// ─── NEW: SMART PIPELINE (Detection + Translation) ────────────────────────────
app.post("/process-ai", async (req, res) => {
  try {
    const { text, targetLanguage } = req.body;
    if (!text || !targetLanguage) {
      return res.status(400).json({ error: "Missing text or targetLanguage" });
    }

    const completion = await groq.chat.completions.create({
      messages: [
        {
          role: "system",
          content: `You are an AI translator. 
          1. Detect the source language.
          2. Fix any OCR typos in the provided text.
          3. Translate to ${targetLanguage}.
          Return ONLY a valid JSON object with the keys: "detectedLanguage" and "translatedText". Do not include any other text.`
        },
        { role: "user", content: text }
      ],
      model: "llama-3.3-70b-versatile",
      temperature: 0.1,
    });

    const responseContent = completion.choices[0]?.message?.content;
    
    // Parse the JSON returned by the AI
    const result = JSON.parse(responseContent);
    res.json(result);

  } catch (err) {
    console.error("AI Processing Error:", err);
    res.status(500).json({ error: "Failed to process AI request" });
  }
});

// ─── START SERVER ─────────────────────────────────────────────────────────────
app.listen(3000, "0.0.0.0", () =>
  console.log("🚀 Server running on http://192.168.30.75:3000")
);