const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const os = require('os');
const { getIO } = require('../socket');
const imageDescriptionService = require('./imageDescriptionService');

const AUDIO_DIR = path.join(__dirname, '..', 'uploads', 'audio');
if (!fs.existsSync(AUDIO_DIR)) fs.mkdirSync(AUDIO_DIR, { recursive: true });

function downloadFile(url) {
    return new Promise((resolve, reject) => {
        const protocol = url.startsWith('https') ? https : http;
        const chunks = [];
        protocol.get(url, (res) => {
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve(Buffer.concat(chunks)));
            res.on('error', reject);
        }).on('error', reject);
    });
}

async function loadPdfAsBuffer(pdfPathOrUrl) {
    if (pdfPathOrUrl.startsWith('http')) {
        return await downloadFile(pdfPathOrUrl);
    }
    const localPath = pdfPathOrUrl.startsWith('/uploads')
        ? path.join(__dirname, '..', pdfPathOrUrl)
        : path.isAbsolute(pdfPathOrUrl) ? pdfPathOrUrl : path.join(__dirname, '..', pdfPathOrUrl);

    if (!fs.existsSync(localPath)) throw new Error(`PDF not found at: ${localPath}`);
    return fs.readFileSync(localPath);
}

async function edgeTTS(text, outputPath) {
    const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
    const tts = new MsEdgeTTS();
    await tts.setMetadata('en-IN-NeerjaNeural', OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {});

    const tmpDir = outputPath + '_tmp';
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

    try {
        await tts.toFile(tmpDir, text);
        tts.close();
        const generatedFile = path.join(tmpDir, 'audio.mp3');
        if (!fs.existsSync(generatedFile)) throw new Error('TTS failed to generate file');
        fs.renameSync(generatedFile, outputPath);
    } finally {
        try { fs.rmdirSync(tmpDir); } catch (_) { }
    }
}

async function generateAudioForText(text, outputPath) {
    const cleanText = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ').trim();
    await edgeTTS(cleanText, outputPath);
}

/**
 * Controller-Compatible Chapter Stub
 * Prevents errors during the initial PDF upload process
 */
async function extractChaptersOnly(material) {
    return [];
}

async function generateFromMaterial(material, userId) {
    const io = getIO();
    try {
        io.to(`user-${userId}`).emit('audio-progress', { progress: 20, message: 'Gemini is reading the PDF...' });

        const pdfBuffer = await loadPdfAsBuffer(material.pdfUrl);
        const speechReadyText = await imageDescriptionService.getSpeechReadyTranscript(pdfBuffer);

        io.to(`user-${userId}`).emit('audio-progress', { progress: 60, message: 'Synthesizing audio...' });

        const mainFilename = `material_${material._id}_${Date.now()}.mp3`;
        const mainOutputPath = path.join(AUDIO_DIR, mainFilename);

        await generateAudioForText(speechReadyText, mainOutputPath);

        io.to(`user-${userId}`).emit('audio-progress', { progress: 90, message: 'Finishing up...' });

        return {
            audioUrl: `/uploads/audio/${mainFilename}`,
            transcript: speechReadyText,
            chapters: [],
            imageDescriptions: []
        };

    } catch (err) {
        console.error('❌ Audio Generation Failed:', err.message);
        throw err;
    }
}

module.exports = {
    generateFromMaterial,
    extractChaptersOnly,
    generateAudioForText,
    loadPdfAsBuffer
};