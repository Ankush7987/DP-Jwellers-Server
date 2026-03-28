const axios = require('axios');
require('dotenv').config();

async function generateDailyCaption(shopName) {
    try {
        const apiKey = process.env.GEMINI_API_KEY;
        // Direct REST API call (Bypasses all package version issues)
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;

        const response = await axios.post(url, {
            contents: [{ 
                parts: [{ 
                    text: `Write a short, engaging daily WhatsApp marketing caption for a jewelry shop named "${shopName}". Include emojis. Make it feel premium and festive. Do not include hashtags. Keep it under 3 lines.` 
                }] 
            }]
        }, {
            headers: { 'Content-Type': 'application/json' }
        });

        // Extracting text from the direct API response
        return response.data.candidates[0].content.parts[0].text;
    } catch (error) {
        console.error("❌ AI Caption Error:", error?.response?.data?.error?.message || error.message);
        return `🌟 Shine bright with the latest collections at ${shopName}! Visit us today for exclusive designs. ✨`; 
    }
}

module.exports = { generateDailyCaption };