const Game = require('../models/Game');
const User = require('../models/User');

const addExp = async (userId, amount) => {
    try {
        const user = await User.findById(userId);
        if (!user) return;

        if (user.exp === undefined) user.exp = 0;
        if (user.level === undefined) user.level = 1;

        user.exp += amount;

        // Level up formula: required exp = level * 100
        while (user.exp >= user.level * 100) {
            user.exp -= user.level * 100;
            user.level += 1;
        }

        await user.save();
    } catch (error) {
        console.error('Error adding EXP:', error);
    }
};

const OPENING_SITUATIONS = [
    "At 2:17 AM, every phone in the city received the same message.",
    "The train screeched to a halt in the middle of a pitch-black tunnel, and the lights went out.",
    "When the safe was finally opened, it contained only a single, warm cup of coffee.",
    "They found the diary on the kitchen table, open to today's date, with their own names written in blood.",
    "The clock struck thirteen, and everyone in the room suddenly forgot the last ten minutes of their lives.",
    "A knock sounded on the cabin door, but when they opened it, only a wet mirror was standing outside."
];

const TWISTS = [
    "Someone in the story is secretly lying.",
    "A character suddenly realizes they are lost.",
    "An unexpected guest arrives with a warning.",
    "A piece of technology completely fails at the worst moment.",
    "A secret from a character's past is accidentally revealed.",
    "A sudden, loud noise breaks the silence from above.",
    "One of the characters drops a key item.",
    "The characters discover a hidden passageway or door.",
    "Time seems to be moving much faster or slower than normal."
];

const SECRET_OBJECTIVES = [
    "Make the detective distrust the main character.",
    "Introduce an object that will become important later.",
    "Make the story more dangerous.",
    "Introduce a character without revealing their identity.",
    "Make two characters have a sudden argument.",
    "Mention a sound that nobody else seems to hear.",
    "Reveal a secret about the current location.",
    "Hint that someone is secretly following the group.",
    "Make a character make a highly irrational decision.",
    "Have a character find a mysterious key or note.",
    "Add a sudden change in the weather that shifts the mood.",
    "Describe a physical detail of a character that seems out of place."
];

const VOTING_CATEGORIES = [
    "Best Continuation",
    "Most Unexpected",
    "Cleverest",
    "Most Suspicious"
];

const STORY_CARDS = [
    { type: "Character", content: "A stranger appears." },
    { type: "Character", content: "An animal with strange behavior joins the group." },
    { type: "Object", content: "A broken key must become important." },
    { type: "Object", content: "A mysterious locked box is found." },
    { type: "Event", content: "The power goes out." },
    { type: "Event", content: "A sudden storm traps everyone inside." },
    { type: "Dark", content: "Someone disappears." },
    { type: "Dark", content: "A strange message written in blood is discovered." },
    { type: "Relationship", content: "Two characters must reveal a secret." },
    { type: "Relationship", content: "A sudden betrayal shifts the dynamics." },
    { type: "Chaos", content: "Something previously established is revealed to be false." },
    { type: "Chaos", content: "An unexpected event completely resets the current plan." }
];

const sendGameStateToClients = async (gameId, io) => {
    try {
        const game = await Game.findById(gameId).populate('participants.userId');
        if (!game) {
            return;
        }

        const userMap = new Map(game.participants.map(participant => {
            return [
                participant.userId._id.toString(),
                {
                    id: participant.userId._id.toString(),
                    name: participant.userId.name,
                    photoUrl: participant.userId.photoUrl,
                    text: participant.text,
                    isCreator: participant.isCreator,
                    hasSubmitted: participant.hasSubmitted,
                    secretObjective: participant.secretObjective,
                }
            ];
        }));

        const gameData = {
            id: game._id,
            name: game.name,
            gameCode: game.gameCode,
            phase: game.phase,
            currentRound: game.currentRound,
            maxRounds: game.maxRounds,
            roundTime: game.roundTime,
            voteTime: game.voteTime,
            maxPlayers: game.maxPlayers,
            history: game.history.map(fragment => ({
                text: fragment.text,
                author: userMap.get(fragment.author.toString()) || { id: fragment.author.toString(), name: 'Unknown' },
                votes: fragment.votes,
                authorObjective: fragment.authorObjective,
                votingCategory: fragment.votingCategory,
                storyCardType: fragment.storyCardType,
                storyCardContent: fragment.storyCardContent,
            })),
            remainingTime: game.remainingTime,
            participants: Array.from(userMap.values()),
            genres: game.genres,
            isPublic: game.isPublic,
            currentRoundPrompt: game.currentRoundPrompt,
            currentVotingCategory: game.currentVotingCategory,
            currentStoryCardType: game.currentStoryCardType,
            currentStoryCardContent: game.currentStoryCardContent,
        };

        const sockets = await io.in(gameId).fetchSockets();
        sockets.forEach(s => {
            if (!s.user) return;
            const mappedParticipants = gameData.participants.map(p => {
                // If phase is writing or voting, hide other players' secretObjective
                if ((game.phase === 'writing' || game.phase === 'voting') && p.id !== s.user.id.toString()) {
                    const { secretObjective, ...rest } = p;
                    return rest;
                }
                return p;
            });
            s.emit('gameStateUpdate', {
                ...gameData,
                participants: mappedParticipants
            });
        });
    } catch (error) {
        console.error('Error sending game state to clients:', error);
    }
};

const gameTimers = {};

const startPhaseTimer = (gameId, io) => {
    clearExistingTimer(gameId);

    gameTimers[gameId] = setInterval(async () => {
        try {
            const game = await Game.findById(gameId);
            if (!game || game.phase === 'finished') {
                clearExistingTimer(gameId);
                return;
            }

            game.remainingTime -= 1;
            await game.save();

            if (game.remainingTime <= 0) {
                await handlePhaseEnd(gameId, io, game);
            } else {
                sendGameStateToClients(gameId, io);
            }
        } catch (error) {
            clearExistingTimer(gameId);
        }
    }, 1000);
};

const clearExistingTimer = (gameId) => {
    if (gameTimers[gameId]) {
        clearInterval(gameTimers[gameId]);
        delete gameTimers[gameId];
    }
};

const handlePhaseEnd = async (gameId, io, game) => {
    if (game.phase === 'writing') {
        await endWritingPhase(gameId, io);
    } else if (game.phase === 'voting') {
        await endVotingPhase(gameId, io);
    }
};

const endWritingPhase = async (gameId, io) => {
    const game = await Game.findById(gameId);
    if (!game || game.phase !== 'writing') return;

    game.phase = 'voting';
    game.remainingTime = game.voteTime;
    game.participants.forEach(participant => {
        participant.hasSubmitted = false;
    });
    await game.save();

    startPhaseTimer(gameId, io);
    sendGameStateToClients(gameId, io);
};

const endVotingPhase = async (gameId, io) => {
    const game = await Game.findById(gameId);
    if (!game || game.phase !== 'voting') return;

    const winningFragment = calculateWinningFragment(game.participants);
    if (winningFragment) {
        const winningParticipant = game.participants.find(p => p.userId.toString() === winningFragment.author.toString());
        game.history.push({
            text: winningFragment.text,
            author: winningFragment.author,
            votes: winningFragment.votes,
            authorObjective: winningParticipant ? winningParticipant.secretObjective : '',
            votingCategory: game.currentVotingCategory || 'Best Continuation',
            storyCardType: game.currentStoryCardType,
            storyCardContent: game.currentStoryCardContent,
        });

        // Award +30 EXP to the round winner
        await addExp(winningFragment.author.toString(), 30);
    }

    if (game.currentRound >= game.maxRounds) {
        game.phase = 'finished';

        // Award +50 EXP to all participants for completing the game
        for (const p of game.participants) {
            await addExp(p.userId.toString(), 50);
        }
    } else {
        game.currentRound += 1;
        game.phase = 'writing';
        game.remainingTime = game.roundTime;

        // Apply new twist and voting category
        game.currentRoundPrompt = TWISTS[Math.floor(Math.random() * TWISTS.length)];
        game.currentVotingCategory = VOTING_CATEGORIES[(game.currentRound - 1) % VOTING_CATEGORIES.length];

        // Apply new Story Card
        const nextCard = STORY_CARDS[Math.floor(Math.random() * STORY_CARDS.length)];
        game.currentStoryCardType = nextCard.type;
        game.currentStoryCardContent = nextCard.content;

        const shuffledObjectives = [...SECRET_OBJECTIVES].sort(() => 0.5 - Math.random());
        game.participants.forEach((participant, idx) => {
            participant.secretObjective = shuffledObjectives[idx % shuffledObjectives.length];
            participant.hasSubmitted = false;
            participant.votedFor = null;
            participant.text = '';
        });

        startPhaseTimer(gameId, io);
    }

    await game.save();
    sendGameStateToClients(gameId, io);
};

const handleClientReconnect = async (gameId, io) => {
    try {
        const game = await Game.findById(gameId);
        if (!game) {
            return;
        }

        sendGameStateToClients(gameId, io);

        if (game.phase !== 'finished') {
            startPhaseTimer(gameId, io);
        }
    } catch (error) {}
};

const calculateWinningFragment = (participants) => {
    const voteCounts = {};

    participants.forEach(participant => {
        if (participant.votedFor) {
            voteCounts[participant.votedFor] = (voteCounts[participant.votedFor] || 0) + 1;
        }
    });

    let maxVotes = -1;
    let winner = null;

    participants.forEach(participant => {
        const votes = voteCounts[participant.userId.toString()] || 0;
        if (participant.text && votes > maxVotes) {
            maxVotes = votes;
            winner = {
                text: participant.text,
                author: participant.userId,
                votes: votes
            };
        }
    });

    return winner;
};

module.exports = {
    sendGameStateToClients,
    startPhaseTimer,
    endWritingPhase,
    endVotingPhase,
    calculateWinningFragment,
    handleClientReconnect,
    OPENING_SITUATIONS,
    TWISTS,
    SECRET_OBJECTIVES,
    VOTING_CATEGORIES,
    STORY_CARDS,
    addExp
};
