import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { aiLimiter, apiLimiter } from '../middleware/security';
import { checkQuota } from '../middleware/quota';
import { ai, GEMINI_MODEL } from '../services/gemini.service';

const router = Router();

router.post("/generate", apiLimiter, aiLimiter, authenticate, checkQuota, async (req, res) => {
  const { lang, jobRole, careerField, difficulty, numQuestions, careerProfile } = req.body;
  if (!ai) return res.status(500).json({ error: "Gemini API key missing" });
  try {
    const promptText = `
You are an expert HR interviewer screening a candidate for the role of ${jobRole} (${careerField}).
The difficulty level is ${difficulty}.
The candidate's profile is:
${JSON.stringify(careerProfile || {}, null, 2)}

Generate ${numQuestions} highly realistic, challenging, and role-specific interview questions. 
Include a mix of technical, behavioral, and CV-based questions.
Output language must be ${lang === "ar" ? "Arabic" : "English"}.

Return ONLY a JSON array of strings containing the questions. Do not include markdown code block formatting like \`\`\`json.
    `;
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ text: promptText }],
      config: { responseMimeType: "application/json" }
    });
    const result = JSON.parse(response.text! || "{}");
    // Ensure we send an array of strings
    if (Array.isArray(result)) {
      res.json({ questions: result });
    } else if (result && result.questions && Array.isArray(result.questions)) {
      res.json({ questions: result.questions });
    } else {
      res.json({ questions: [lang === "ar" ? "حدث خطأ في توليد الأسئلة، يرجى المحاولة." : "Failed to generate questions. Please retry."] });
    }
  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("Interview API overloaded - using fallback.");
    } else {
      if (err?.status === 403) {
        console.log("Gemini API permission/model access error.");
      } else {
        console.log("Interview generate error:", err?.message || err);
      }
    }
    res.json({ questions: [lang === "ar" ? "ماهي خبراتك السابقة؟" : "What is your previous experience?"] });
  }
});


router.post("/score", apiLimiter, aiLimiter, authenticate, async (req, res) => {
  const { lang, questions, jobRole, careerField, difficulty } = req.body;
  if (!ai) return res.status(500).json({ error: "Gemini API key missing" });
  try {
    const promptText = `
You are an expert HR Interviewer and Coach.
You have just interviewed a candidate for the role of ${jobRole} (${careerField}) at ${difficulty} difficulty.
Here are the questions asked and the candidate's answers:
${JSON.stringify(questions, null, 2)}

Evaluate the candidate's performance. 
Return ONLY structured JSON data. Make sure it is strictly valid JSON format without markdown code tags.
Language: ${lang === "ar" ? "Arabic" : "English"}.
Schema:
{
  "questions": [
    { "question": "...", "answer": "...", "feedback": "Detailed expert feedback on how to improve this answer" }
  ],
  "overallScore": number (0-100),
  "communicationScore": number (0-100),
  "technicalScore": number (0-100),
  "confidenceScore": number (0-100),
  "strengths": ["string", "string"],
  "weaknesses": ["string", "string"],
  "improvements": ["string"]
}
    `;
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ text: promptText }],
      config: { responseMimeType: "application/json" }
    });
    res.json(JSON.parse(response.text! || "{}"));
  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("Interview scoring API overloaded.");
    } else {
      if (err?.status === 403) {
        console.log("Gemini API permission/model access error.");
      } else {
        console.log("Interview score error:", err?.message || err);
      }
    }
    res.json({ error: "Failed to score" });
  }
});

// ----------------------
// PARSE CARD ENDPOINT
// ----------------------

export default router;
