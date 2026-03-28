const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const QRCode = require('qrcode'); 
const sharp = require('sharp'); 
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));

const tempDir = path.join(__dirname, 'temp_uploads');
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

// --- WhatsApp Connection State ---
let waStatus = 'initializing'; 
let waQrCode = null;
let campaignProgress = { isActive: false, total: 0, sent: 0, failed: 0, status: 'idle' };

// ✅ FIXED: delay function math logic fixed
const delay = (ms) => new Promise(res => setTimeout(res, ms));
const getRandomDelay = (min, max) => Math.floor(Math.random() * (max - min + 1) + min);

// ✅ DEPLOYMENT READY: Puppeteer args added for cloud environments (Render/Vercel)
const waClient = new Client({
    authStrategy: new LocalAuth(),
    authTimeoutMs: 60000, 
    puppeteer: { 
        headless: true, 
        args: [
            '--no-sandbox', 
            '--disable-setuid-sandbox', 
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--single-process',
            '--disable-gpu'
        ] 
    }
});

waClient.on('qr', async (qr) => {
    console.log('📲 QR Code generated, sending to UI...');
    waQrCode = await QRCode.toDataURL(qr); 
    waStatus = 'needs_scan';
});
waClient.on('ready', () => {
    console.log('\n✅ [SYSTEM] WhatsApp Bot Ready!');
    waQrCode = null; waStatus = 'connected';
});
waClient.on('disconnected', () => {
    console.log('❌ [WHATSAPP] Disconnected. Re-initializing...');
    waStatus = 'needs_scan'; waQrCode = null; waClient.initialize(); 
});
waClient.initialize().catch(err => console.error('❌ [WHATSAPP] Init Error:', err.message));

app.get('/api/wa-status', (req, res) => res.json({ status: waStatus, qr: waQrCode }));
app.get('/api/send-progress', (req, res) => res.json(campaignProgress));


// --- 1. AI Generation ---
async function generateAiImage(prompt, maxRetries = 3) {
    const hfUrl = 'https://router.huggingface.co/hf-inference/models/stabilityai/stable-diffusion-xl-base-1.0';
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const response = await axios.post(
                hfUrl, { inputs: prompt },
                {
                    headers: { 'Authorization': `Bearer ${process.env.HF_API_KEY.trim()}`, 'Content-Type': 'application/json', 'Accept': 'image/jpeg' },
                    responseType: 'arraybuffer',
                    timeout: 60000 
                }
            );
            const buffer = Buffer.from(response.data);
            if (buffer.length < 20000) throw new Error(`Buffer too small.`);
            return `data:image/jpeg;base64,${buffer.toString('base64')}`;
        } catch (error) {
            const status = error.response ? error.response.status : 'Unknown';
            if (status === 503 && attempt < maxRetries) {
                await delay(15000);
                continue;
            }
            if (attempt === maxRetries) throw new Error(`Failed to generate AI image.`);
            await delay(3000);
        }
    }
}

app.post('/api/get-ai-idea', async (req, res) => {
    try {
        const { userIdea, shopName } = req.body;
        let whatsappCaption = `🌟 Celebrate with ${shopName}! Special collection awaits. ✨`;
        let posterHeadline = "Festive Greetings";
        let enhancedPrompt = `cinematic jewelry, ${userIdea}, luxury, highly detailed, high space at bottom for text, vertical story layout`;

        try {
            const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
            const aiPrompt = `User's idea: "${userIdea}". Promotinal jewelry poster for ${shopName}. 
            Write exactly: 1. Visual Prompt (Max 15 words) focusing on visual elements and vertical layout with high bottom space, no text.
            2. 2-line WhatsApp caption with emojis. 
            3. 3 word short poster headline. Separate with "---"`;
            const geminiRes = await axios.post(geminiUrl, { contents: [{ parts: [{ text: aiPrompt }] }] }, { headers: { 'Content-Type': 'application/json' }, timeout: 10000 });
            const parts = geminiRes.data.candidates[0].content.parts[0].text.split('---');
            if (parts.length >= 3) {
                enhancedPrompt = parts[0].trim().substring(0, 150) + `, highly vertical layout, no text inside image`;
                whatsappCaption = parts[1].trim(); posterHeadline = parts[2].trim(); 
            }
        } catch (err) {}

        const base64Image = await generateAiImage(enhancedPrompt, 3);
        res.status(200).json({ success: true, bgImageUrl: base64Image, caption: whatsappCaption, headline: posterHeadline });
    } catch (error) {
        res.status(500).json({ success: false, error: "AI Poster Generation failed." });
    }
});

// --- 2. ADVANCED WATERMARK PROCESSOR ---
app.post('/api/process-watermark', async (req, res) => {
    try {
        const { base64Image, shopName, phone, address } = req.body;
        if (!base64Image) return res.status(400).json({ success: false, error: "No image provided." });

        console.log("⏳ [SYSTEM] Watermarking custom image...");

        const imageBuffer = Buffer.from(base64Image.replace(/^data:image\/\w+;base64,/, ""), 'base64');

        const metadata = await sharp(imageBuffer).metadata();
        const inputWidth = metadata.width || 1080;
        const inputHeight = metadata.height || 1920;

        const baseSharp = sharp(imageBuffer)
            .resize(1080, 1920, { 
                fit: 'cover', 
                position: 'top', 
                background: { r: 15, g: 23, b: 42, alpha: 1 } 
            })
            .jpeg();

        const canvasWidth = 1080;
        const canvasHeight = 1920;
        
        const footerHeight = Math.floor(canvasHeight * 0.25);
        const footerBand = await sharp({
            create: {
                width: canvasWidth,
                height: footerHeight,
                channels: 4,
                background: { r: 15, g: 23, b: 42, alpha: 0.85 }
            }
        }).png().toBuffer();

        const createSvgText = (text, size, color, weight) => Buffer.from(`
            <svg width="1000" height="120">
                <text x="50%" y="50%" dy=".3em" text-anchor="middle" font-size="${size}" fill="${color}" font-weight="${weight}" font-family="Georgia, serif">
                    ${text}
                </text>
            </svg>`);

        const shopNameSvg = createSvgText(shopName, 75, '#d4af37', 'bold'); 
        const addressSvg = createSvgText(`📍 ${address}`, 35, '#ffffff', 'normal'); 
        const phoneSvg = createSvgText(`📞 ${phone}`, 45, '#4ade80', 'bold'); 

        const finalBuffer = await baseSharp
            .composite([
                { input: footerBand, top: canvasHeight - footerHeight, left: 0 },
                { input: shopNameSvg, top: canvasHeight - footerHeight + 60, left: 40 }, 
                { input: addressSvg, top: canvasHeight - footerHeight + 180, left: 40 }, 
                { input: phoneSvg, top: canvasHeight - footerHeight + 250, left: 40 }   
            ])
            .toBuffer();

        console.log("✅ [SYSTEM] Watermark applied successfully.");
        res.status(200).json({ success: true, processedImageUrl: `data:image/jpeg;base64,${finalBuffer.toString('base64')}` });

    } catch (error) {
        console.error("🚨 [SYSTEM_ERROR]: Watermarking failed:", error.message);
        res.status(500).json({ success: false, error: "Image processing failed." });
    }
});

// --- 3. BULK SENDER ---
app.post('/api/send-poster', async (req, res) => {
    if (waStatus !== 'connected') return res.status(400).json({ error: "WhatsApp not connected." });
    if (campaignProgress.isActive) return res.status(400).json({ error: "A campaign is already running!" });

    try {
        const { numbers, base64Image, caption } = req.body;
        campaignProgress = { isActive: true, total: numbers.length, sent: 0, failed: 0, status: 'running' };

        let hasImage = false; let finalImagePath = ''; let media = null;
        if (base64Image) {
            hasImage = true;
            const base64Data = base64Image.replace(/^data:image\/\w+;base64,/, "");
            finalImagePath = path.join(tempDir, `send_${Date.now()}.jpg`);
            fs.writeFileSync(finalImagePath, base64Data, 'base64');
            media = MessageMedia.fromFilePath(finalImagePath);
        }

        res.status(200).json({ success: true, message: `🚀 Campaign started for ${numbers.length} contacts!` });

        (async () => {
            console.log(`\n📢 [SYSTEM] Campaign start for ${numbers.length} numbers.`);
            for (let i = 0; i < numbers.length; i++) {
                const cleanNum = numbers[i].replace(/\D/g, '');
                if (cleanNum.length >= 10) {
                    try {
                        const chatId = `91${cleanNum.slice(-10)}@c.us`;
                        if (hasImage) { await waClient.sendMessage(chatId, media, { caption: caption || '' }); } 
                        else { await waClient.sendMessage(chatId, caption); }
                        campaignProgress.sent++;
                    } catch (err) {
                        campaignProgress.failed++;
                    }
                }
                if (i < numbers.length - 1) {
                    if ((i + 1) % 15 === 0) { await delay(60000); } 
                    else { await delay(getRandomDelay(8000, 16000)); }
                }
            }
            campaignProgress.isActive = false; campaignProgress.status = 'completed';
            if (hasImage && fs.existsSync(finalImagePath)) fs.unlinkSync(finalImagePath);
            console.log("🎉 [SYSTEM] Campaign completed.");
        })(); 

    } catch (error) {
        campaignProgress.isActive = false;
        res.status(500).json({ success: false, error: "Failed to start campaign." });
    }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));