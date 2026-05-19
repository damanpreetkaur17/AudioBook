const User = require('../models/User');
const jwt = require('jsonwebtoken');
const sendEmail = require('../utils/sendEmail');
const crypto = require('crypto');

// Helper to generate JWT
const generateToken = (id) => {
    return jwt.sign({ id }, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRE || '7d',
    });
};

// ─── REGISTER ────────────────────────────────────────────────────────────────
exports.register = async (req, res) => {
    try {
        const { name, email, password, role } = req.body;

        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ success: false, message: 'Email already exists' });
        }

        const user = new User({ name, email, password, role: role || 'student' });
        const rawToken = user.createVerificationToken();
        await user.save();

        const verifyUrl = `${process.env.BASE_URL}/api/auth/verify/${rawToken}`;

        const html = `
            <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; max-width: 600px;">
                <h2 style="color: #14b8a6;">Welcome to AccessLearn!</h2>
                <p>Hi ${name}, please verify your account to start learning.</p>
                <div style="margin: 30px 0;">
                    <a href="${verifyUrl}" style="background: #14b8a6; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold;">Verify My Account</a>
                </div>
                <p style="font-size: 12px; color: #888;">If the button doesn't work, copy this link: <br/> ${verifyUrl}</p>
            </div>
        `;

        try {
            await sendEmail({ email: user.email, subject: 'Verify your AccessLearn Account', html });
            res.status(201).json({ success: true, message: 'Verification email sent' });
        } catch (err) {
            user.verificationToken = undefined;
            user.verificationTokenExpires = undefined;
            await user.save({ validateBeforeSave: false });
            return res.status(500).json({ success: false, message: 'Email service error' });
        }
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── VERIFY EMAIL ────────────────────────────────────────────────────────────
exports.verifyEmail = async (req, res) => {
    try {
        const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');

        const user = await User.findOne({
            verificationToken: hashedToken,
            verificationTokenExpires: { $gt: Date.now() }
        });

        if (!user) {
            return res.status(400).send(`
                <div style="font-family: sans-serif; text-align: center; padding: 50px;">
                    <h1>Verification Link Used or Expired</h1>
                    <p>If you haven't verified yet, please register again. If you have, you can log in now.</p>
                    <a href="${process.env.FRONTEND_URL}/login" style="color: #14b8a6;">Go to Login Page</a>
                </div>
            `);
        }

        user.isVerified = true;
        user.verificationToken = undefined;
        user.verificationTokenExpires = undefined;
        await user.save();

        console.log(`✅ Success: ${user.email} is now verified.`);
        res.redirect(`${process.env.FRONTEND_URL}/login?verified=true`);
    } catch (error) {
        console.error("Verification error:", error);
        res.status(500).send('<h1>Server Error</h1>');
    }
};

// ─── LOGIN ───────────────────────────────────────────────────────────────────
exports.login = async (req, res) => {
    try {
        const { email, password } = req.body;
        const user = await User.findOne({ email }).select('+password');

        if (!user || !(await user.matchPassword(password))) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        if (!user.isVerified) {
            return res.status(401).json({ success: false, message: 'Please verify your email first' });
        }

        user.lastLogin = Date.now();
        await user.save({ validateBeforeSave: false });

        const token = generateToken(user._id);
        res.status(200).json({
            success: true,
            token,
            user: { _id: user._id, name: user.name, email: user.email, role: user.role }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── GET ME ──────────────────────────────────────────────────────────────────
exports.getMe = async (req, res) => {
    try {
        res.status(200).json({ success: true, user: req.user });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── UPDATE PROFILE ──────────────────────────────────────────────────────────
exports.updateProfile = async (req, res) => {
    try {
        const { name, gradeLevel, subject, preferredSpeed } = req.body;

        const updates = {};
        if (name) updates.name = name;
        if (gradeLevel !== undefined) updates.gradeLevel = gradeLevel;
        if (subject !== undefined) updates.subject = subject;
        if (preferredSpeed !== undefined) updates.preferredSpeed = preferredSpeed;

        const user = await User.findByIdAndUpdate(req.user._id, updates, {
            new: true,
            runValidators: true,
        });

        res.status(200).json({ success: true, user });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};