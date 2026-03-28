const sharp = require('sharp');
const path = require('path');

async function createAdBanner(baseImagePath, logoPath, outputPath, shopName, offerText) {
    try {
        const width = 1080;
        const height = 1080;

        // 1. Logo ko resize karna (Top-Right corner ke liye)
        const resizedLogo = await sharp(logoPath)
            .resize(180, 180, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .toBuffer();

        // 2. Dynamic Text ke liye SVG banner banate hain
        const svgText = `
            <svg width="${width}" height="${height}">
                <rect x="0" y="${height - 200}" width="${width}" height="200" fill="rgba(0,0,0,0.7)" />
                
                <text x="50%" y="${height - 110}" font-family="Arial, sans-serif" font-size="55" fill="#f1c40f" font-weight="bold" text-anchor="middle">
                    ${shopName}
                </text>
                
                <text x="50%" y="${height - 40}" font-family="Arial, sans-serif" font-size="35" fill="#ffffff" text-anchor="middle">
                    ${offerText}
                </text>
            </svg>
        `;

        const svgBuffer = Buffer.from(svgText);

        // 3. Image merge karna
        await sharp(baseImagePath)
            .resize(width, height, { fit: 'cover' })
            .composite([
                { input: resizedLogo, gravity: 'northeast' }, 
                { input: svgBuffer, top: 0, left: 0 }         
            ])
            .toFile(outputPath);

        console.log("✅ Professional Ad Banner created at:", outputPath);
        return outputPath;
    } catch (error) {
        console.error("Banner Generation Error:", error);
        throw error;
    }
}

module.exports = { createAdBanner };