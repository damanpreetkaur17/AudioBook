const express = require('express');
const router = express.Router();
const {
    getMaterials,
    getMaterial,
    createMaterial,
    updateMaterial,
    deleteMaterial,
    generateAudio,
    streamAudio,
    generateQuizFromMaterial,
} = require('../controllers/materialController');
const { protect } = require('../middleware/auth');
const { requireTeacher } = require('../middleware/roles');
const { uploadPDF } = require('../config/cloudinary');

// --- Public/Student Routes ---
router.get('/', protect, getMaterials);
router.get('/:id', protect, getMaterial);
router.get('/:id/stream', streamAudio);
// Note: streamChapterAudio was removed as Gemini generates one continuous narrative

// --- Teacher Only Routes ---
router.post('/', protect, requireTeacher, uploadPDF.single('pdf'), createMaterial);
router.put('/:id', protect, requireTeacher, updateMaterial);
router.delete('/:id', protect, requireTeacher, deleteMaterial);

// Gemini-First Logic Routes
router.post('/:id/generate-audio', protect, requireTeacher, generateAudio);
router.post('/:id/generate-quiz', protect, requireTeacher, generateQuizFromMaterial);

// Note: publishMaterial and uploadAudioFile were removed to let generateAudio handle the full lifecycle
module.exports = router;