const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();

// ===== Signup =====
router.post('/signup', async (req, res) => {
    try {
        const { username, password } = req.body;
        
        // Read existing users
        const users = await req.userDB.read();
        
        // Check if username already exists
        if (Object.values(users).find(u => u.username === username)) {
            return res.status(400).json({ error: '❌ Username already exists' });
        }

        // Generate unique ID
        const userId = Date.now().toString();

        // Create new user
        const newUser = {
            [userId]: {
                id: userId,
                username,
                password: await bcrypt.hash(password, 8),
                balance: 0,
                tier: "Iron",
                transactions: []
            }
        };

        // Merge new user with existing users
        const updatedUsers = { ...users, ...newUser };

        // Write updated users back to DB
        await req.userDB.write(updatedUsers);

        // Set session
        req.session.user = newUser[userId];
        
        res.redirect('/dashboard.html');
    } catch (error) {
        console.error('Signup error:', error);
        res.status(500).json({ error: 'Signup failed' });
    }
});

// ===== Login =====
router.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        
        // Read users
        const users = await req.userDB.read();
        
        // Find user
        const userEntry = Object.entries(users).find(([_, u]) => u.username === username);
        
        if (!userEntry) {
            return res.status(400).json({ error: '❌ Invalid username or password' });
        }

        const user = userEntry[1];

        // Verify password
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ error: '❌ Invalid username or password' });
        }

        // Set session
        req.session.user = user;
        
        res.redirect('/dashboard.html');
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

// ===== Logout =====
router.get('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error('Logout error:', err);
        }
        res.redirect('/login.html');
    });
});

// ===== Get User Profile =====
router.get('/profile', async (req, res) => {
    try {
        // Ensure user is logged in
        if (!req.session.user) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        // Fetch latest user data
        const users = await req.userDB.read();
        const user = users[req.session.user.id];

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Return user profile (excluding sensitive info)
        const { password, ...userProfile } = user;
        res.json(userProfile);
    } catch (error) {
        console.error('Profile fetch error:', error);
        res.status(500).json({ error: 'Could not fetch profile' });
    }
});

module.exports = router;
