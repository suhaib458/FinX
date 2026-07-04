import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { aiLimiter, apiLimiter } from '../middleware/security';
import { ai, GEMINI_MODEL } from '../services/gemini.service';

const router = Router();

router.post("/parse-sms", apiLimiter, aiLimiter, authenticate, async (req, res) => {
  const { smsText, language } = req.body;
  const lang = language === "ar" ? "ar" : "en";
  if (!ai) return res.status(500).json({ error: "Gemini API key missing" });

  try {
    const promptText = `
Extract the transaction details from this raw bank SMS.
Return ONLY structured JSON data. Ensure the language is ${lang === "ar" ? "Arabic" : "English"}.
SMS: "${smsText}"
JSON Schema:
{
  "amount": number (positive for income/deposits, negative for purchases/withdrawals),
  "currency": "string",
  "merchant": "string (the store or 'Bank' for salary/deposit)",
  "type": "income" | "expense",
  "date": "string (readable date)",
  "category": "string (smart categorization like 'Groceries', 'Salary', 'Dining', 'Shopping')",
  "title": "string (A short, clean note title)"
}
`;
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ text: promptText }],
      config: { responseMimeType: "application/json" },
    });
    res.json(JSON.parse(response.text! || "{}"));
  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("SMS parser Rate Limit/Overloaded - Using mock parser.");
    } else {
      console.log("SMS parser err", err?.message || err);
    }
    res.json({
      amount: -50,
      currency: "JOD",
      merchant: "Store",
      type: "expense",
      date: new Date().toISOString().split("T")[0],
      category: "Shopping",
      title: "Manual SMS Parse",
    });
  }
});

// --- Interview Simulator Endpoints ---

export default router;
