const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const bcrypt = require('bcryptjs');
const router = express.Router();

// Create backups directory if it doesn't exist
const backupsFolder = path.join(__dirname, '../backups');

// ===== Admin Middleware =====
const adminOnly = (req, res, next) => {
    if (!req.session.user || req.session.user.role !== 'admin') {
        return res.status(403).json({ error: '❌ Access denied' });
    }
    next();
};

// ===== 1️⃣ View All Users =====
router.get('/users', adminOnly, async (req, res) => {
    try {
        const users = await req.userDB.read();
        
        // Remove sensitive information
        const sanitizedUsers = Object.entries(users).map(([id, user]) => {
            const { password, ...safeUser } = user;
            return { ...safeUser, id };
        });

        res.json({
            users: sanitizedUsers,
            totalUsers: sanitizedUsers.length
        });
    } catch (error) {
        console.error('Fetch users error:', error);
        res.status(500).json({ error: 'Could not fetch users' });
    }
});

// ===== 2️⃣ View All Transactions =====
router.get('/transactions', adminOnly, async (req, res) => {
    try {
        const users = await req.userDB.read();
        const allTransactions = [];

        // Collect transactions from all users
        Object.values(users).forEach(user => {
            if (user.transactions && user.transactions.length) {
                allTransactions.push(...user.transactions.map(t => ({
                    ...t,
                    username: user.username
                })));
            }
        });

        // Sort transactions by date (most recent first)
        allTransactions.sort((a, b) => new Date(b.date) - new Date(a.date));

        res.json({
            transactions: allTransactions,
            totalTransactions: allTransactions.length
        });
    } catch (error) {
        console.error('Fetch transactions error:', error);
        res.status(500).json({ error: 'Could not fetch transactions' });
    }
});

// ===== 3️⃣ View All Orders =====
router.get('/orders', adminOnly, async (req, res) => {
    try {
        const users = await req.userDB.read();
        const allOrders = [];

        // Collect orders from all users
        Object.values(users).forEach(user => {
            if (user.orders && user.orders.length) {
                allOrders.push(...user.orders.map(o => ({
                    ...o,
                    username: user.username
                })));
            }
        });

        // Sort orders by date (most recent first)
        allOrders.sort((a, b) => new Date(b.date) - new Date(a.date));

        res.json({
            orders: allOrders,
            totalOrders: allOrders.length
        });
    } catch (error) {
        console.error('Fetch orders error:', error);
        res.status(500).json({ error: 'Could not fetch orders' });
    }
});

// ===== 4️⃣ Add User =====
router.post('/add-user', adminOnly, async (req, res) => {
    try {
        const { username, password, tier } = req.body;

        // Validate input
        if (!username) {
            return res.status(400).json({ error: '❌ Username is required' });
        }

        // Read current users
        const users = await req.userDB.read();

        // Check if username already exists
        if (Object.values(users).some(u => u.username === username)) {
            return res.status(400).json({ error: '❌ Username already exists' });
        }

        // Generate unique ID
        const userId = Date.now().toString();

        // Hash password if provided
        const hashedPassword = password 
            ? await bcrypt.hash(password, 8) 
            : null;

        // Create new user
        const newUser = {
            [userId]: {
                id: userId,
                username,
                password: hashedPassword,
                balance: 0,
                tier: tier || "Iron",
                transactions: [],
                orders: []
            }
        };

        // Write updated users back to DB
        await req.userDB.write({
            ...users,
            ...newUser
        });

        res.status(201).json({
            message: `✅ User ${username} added successfully`,
            userId,
            tier: newUser[userId].tier
        });
    } catch (error) {
        console.error('Add user error:', error);
        res.status(500).json({ error: 'Could not add user' });
    }
});

// ===== 5️⃣ Delete User =====
router.post('/delete-user', adminOnly, async (req, res) => {
    try {
        const { userId } = req.body;
        const users = await req.userDB.read();

        // Verify user exists
        if (!users[userId]) {
            return res.status(404).json({ error: "❌ User not found" });
        }

        // Prevent deleting admin users
        if (users[userId].tier === 'Admin') {
            return res.status(403).json({ error: "❌ Cannot delete admin user" });
        }

        // Remove user
        delete users[userId];

        // Write updated users back to DB
        await req.userDB.write(users);

        res.json({ 
            message: `✅ User deleted successfully`,
            userId 
        });
    } catch (error) {
        console.error('Delete user error:', error);
        res.status(500).json({ error: 'Could not delete user' });
    }
});

// ===== 6️⃣ Reset All Non-Admin Data =====
router.get('/reset', adminOnly, async (req, res) => {
    try {
        // Ensure backups folder exists
        await fs.mkdir(backupsFolder, { recursive: true });

        // Read current users
        const users = await req.userDB.read();

        // Create backup filename
        const timestamp = Date.now();
        const backupFilename = `users_backup_${timestamp}.json`;
        const fullBackupPath = path.join(backupsFolder, backupFilename);

        // Write full backup
        await fs.writeFile(fullBackupPath, JSON.stringify(users, null, 2));

        // Keep only admin users
        const adminUsers = Object.fromEntries(
            Object.entries(users).filter(([_, user]) => user.tier === 'Admin')
        );

        // Reset database
        await req.userDB.write(adminUsers);

        res.json({
            message: '✅ Simulation reset successfully',
            backupFile: backupFilename,
            remainingUsers: Object.keys(adminUsers).length,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error('Reset error:', error);
        res.status(500).json({ 
            error: 'Could not reset simulation',
            details: error.message 
        });
    }
});

// ===== 7️⃣ Restore Backup =====
router.post('/restore', adminOnly, async (req, res) => {
    try {
        const { backupName } = req.body;
        const backupPath = path.join(backupsFolder, backupName);

        // Check if backup exists
        try {
            await fs.access(backupPath);
        } catch {
            return res.status(404).json({ error: "❌ Backup not found" });
        }

        // Read backup file
        const backupData = await fs.readFile(backupPath, 'utf8');
        const parsedBackup = JSON.parse(backupData);

        // Write backup to database
        await req.userDB.write(parsedBackup);

        res.json({
            message: `✅ Backup ${backupName} restored successfully`,
            restoredUsers: Object.keys(parsedBackup).length
        });
    } catch (error) {
        console.error('Restore backup error:', error);
        res.status(500).json({ error: 'Could not restore backup' });
    }
});

// ===== 8️⃣ List Available Backups =====
router.get('/backups', adminOnly, async (req, res) => {
    try {
        // Ensure backups folder exists
        await fs.mkdir(backupsFolder, { recursive: true });

        // Read backup files
        const backupFiles = await fs.readdir(backupsFolder);
        
        // Get file details
        const backups = await Promise.all(
            backupFiles.map(async (filename) => {
                const fullPath = path.join(backupsFolder, filename);
                const stats = await fs.stat(fullPath);
                return {
                    name: filename,
                    size: stats.size,
                    created: stats.birthtime.toISOString()
                };
            })
        );

        // Sort backups by creation date (most recent first)
        backups.sort((a, b) => new Date(b.created) - new Date(a.created));

        res.json({
            backups,
            totalBackups: backups.length
        });
    } catch (error) {
        console.error('List backups error:', error);
        res.status(500).json({ error: 'Could not list backups' });
    }
});

module.exports = router;
