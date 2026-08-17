const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    firebaseId: {
        type: String,
        required: true,
        unique: true
    },
    name: {
        type: String,
        required: true,
        default: 'Anonymous'
    },
    photoUrl: {
        type: String,
        default: ''
    },
    exp: {
        type: Number,
        default: 0
    },
    level: {
        type: Number,
        default: 1
    }
});

const User = mongoose.model('User', userSchema);

module.exports = User;
