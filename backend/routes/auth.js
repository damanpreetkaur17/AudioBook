const express = require('express');
const router = express.Router();
const {
    register,
    login,
    getMe,
    updateProfile,
    verifyEmail
} = require('../controllers/authController');
const { protect } = require('../middleware/auth');

// Public routes
router.post('/register', register);
router.post('/login', login);
router.get('/verify/:token', verifyEmail); // Link in email: BASE_URL/api/auth/verify/token

// Private routes
router.get('/me', protect, getMe);
router.put('/profile', protect, updateProfile);

module.exports = router;