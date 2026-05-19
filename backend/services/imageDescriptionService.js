const { GoogleGenerativeAI } = require('@google/generative-ai');

// Force the SDK to use the stable v1 production endpoint
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

async function getSpeechReadyTranscript(pdfBuffer) {
    try {
        console.log('🚀 Routing request through stable v1 production endpoint...');

        /**
         * 2026 STABLE CONFIGURATION
         * Model: gemini-2.5-flash (The current price-performance leader)
         * Version: Force 'v1'
         */
        const model = genAI.getGenerativeModel(
            { model: "gemini-2.5-flash" },
            { apiVersion: 'v1' }
        );

        const pdfData = {
            inlineData: {
                data: pdfBuffer.toString("base64"),
                mimeType: "application/pdf"
            }
        };

        const prompt = `Convert this PDF into a narrative for Text-to-Speech. 
                        Read math like x^2 as "x squared". Describe diagrams briefly. 
                        Return ONLY plain text.`;

        const result = await model.generateContent([prompt, pdfData]);
        return result.response.text().trim();

    } catch (error) {
        console.error('❌ Connection Error:', error.message);

        // If 2.5-flash fails, try the absolute latest 3-flash
        if (error.message.includes('404')) {
            console.log('🔄 Trying alternative model: gemini-3-flash...');
            const fallbackModel = genAI.getGenerativeModel({ model: "gemini-3-flash" }, { apiVersion: 'v1' });
            const fallbackResult = await fallbackModel.generateContent([prompt, pdfData]);
            return fallbackResult.response.text().trim();
        }
        throw error;
    }
}

module.exports = { getSpeechReadyTranscript };