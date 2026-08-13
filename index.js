const fs = require('fs');
const path = require('path');
require('dotenv').config();
const { Client, GatewayIntentBits, EmbedBuilder, PermissionsBitField, SlashCommandBuilder, PermissionFlagsBits, REST, Routes } = require('discord.js');

const BOT_TOKEN = process.env.BOT_TOKEN;
const CLIENT_ID = Number(process.env.CLIENT_ID);
const GUILD_ID = process.env.GUILD_ID;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const DATA_FILE = path.join(__dirname, 'data.json');
const PREFIX = '!';



function loadData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    if (!raw.trim()) return {};
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === 'ENOENT') {
      fs.writeFileSync(DATA_FILE, '{}');
      return {};
    }
    console.error('Failed to load data:', error);
    return {};
  }
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function getServerData(guildId) {
  const data = loadData();
  if (!data[guildId]) data[guildId] = {};
  saveData(data);
  return data[guildId];
}

function getUserData(guildId, userId) {
  const serverData = getServerData(guildId);
  const userData = serverData[userId];
  
  // Handle backward compatibility - if it's just a number, convert to object
  if (typeof userData === 'number') {
    return { points: userData, riotPointsDue: 0 };
  }
  
  // Return existing object or default
  return userData || { points: 0, riotPointsDue: 0 };
}

function getUserPoints(guildId, userId) {
  const userData = getUserData(guildId, userId);
  return Number(userData.points || 0);
}

function setUserPoints(guildId, userId, amount) {
  const data = loadData();
  if (!data[guildId]) data[guildId] = {};
  
  const current = getUserData(guildId, userId);
  data[guildId][userId] = {
    points: Math.max(0, Number(amount) || 0),
    riotPointsDue: current.riotPointsDue
  };
  saveData(data);
  return data[guildId][userId].points;
}

function addUserPoints(guildId, userId, amount) {
  const current = getUserPoints(guildId, userId);
  return setUserPoints(guildId, userId, current + amount);
}

function getUserRiotPointsDue(guildId, userId) {
  const userData = getUserData(guildId, userId);
  return Number(userData.riotPointsDue || 0);
}

function setUserRiotPointsDue(guildId, userId, amount) {
  const data = loadData();
  if (!data[guildId]) data[guildId] = {};
  
  const current = getUserData(guildId, userId);
  data[guildId][userId] = {
    points: current.points,
    riotPointsDue: Math.max(0, Number(amount) || 0)
  };
  saveData(data);
  return data[guildId][userId].riotPointsDue;
}

function addUserRiotPointsDue(guildId, userId, amount) {
  const current = getUserRiotPointsDue(guildId, userId);
  return setUserRiotPointsDue(guildId, userId, current + amount);
}

function canManagePoints(member) {
  if (!member) return false;
  return member.permissions.has(PermissionsBitField.Flags.Administrator) ||
    member.permissions.has(PermissionsBitField.Flags.ManageGuild) ||
    member.permissions.has(PermissionsBitField.Flags.ManageMessages);
}

function getLeaderboard(guildId) {
  const data = loadData();
  const guildData = data[guildId] || {};
  return Object.entries(guildData)
    .map(([userId, userData]) => {
      // Handle backward compatibility - if userData is just a number, convert it
      const points = typeof userData === 'number' ? userData : (Number(userData.points) || 0);
      return { userId, points };
    })
    .sort((a, b) => b.points - a.points)
    .slice(0, 10);
}

function formatLeaderboard(guild, entries) {
  if (!entries.length) {
    return 'No Funny Bones have been awarded yet.';
  }

  return entries
    .map((entry, index) => {
      const user = guild.members.cache.get(entry.userId)?.user || { username: `User ${entry.userId}` };
      return `${index + 1}. ${user.username} — ${entry.points} Funny Bones`;
    })
    .join('\n');
}

const commands = [
  new SlashCommandBuilder()
    .setName('givebone')
    .setDescription('Award 1 Funny Bone to a specific user.')
    .addUserOption((option) =>
      option.setName('user').setDescription('User to award a Funny Bone to').setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName('takebone')
    .setDescription('Remove 1 Funny Bone from a specific user.')
    .addUserOption((option) =>
      option.setName('user').setDescription('User to remove a Funny Bone from').setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName('bones')
    .setDescription('Check a user\'s Funny Bones total.')
    .addUserOption((option) =>
      option.setName('user').setDescription('User whose Funny Bones total you want to view').setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('bonesboard')
    .setDescription('Show the top Funny Bone earners in the server.'),

  new SlashCommandBuilder()
    .setName('giveriotdue')
    .setDescription('Award Riot Points Due to a user.')
    .addUserOption((option) =>
      option.setName('user').setDescription('User to award Riot Points Due to').setRequired(true)
    )
    .addIntegerOption((option) =>
      option.setName('amount').setDescription('Amount of Riot Points Due to give').setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName('takeriotdue')
    .setDescription('Remove Riot Points Due from a user.')
    .addUserOption((option) =>
      option.setName('user').setDescription('User to remove Riot Points Due from').setRequired(true)
    )
    .addIntegerOption((option) =>
      option.setName('amount').setDescription('Amount of Riot Points Due to remove').setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName('riotdue')
    .setDescription('Check a user\'s Riot Points Due.')
    .addUserOption((option) =>
      option.setName('user').setDescription('User whose Riot Points Due you want to view').setRequired(false)
    )
];

async function registerSlashCommands() {
  const rest = new REST({ version: '10' }).setToken(BOT_TOKEN);

  try {
    console.log('Registering slash commands...');
    await rest.put(
      Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
      { body: commands.map((command) => command.toJSON()) }
    );
    console.log('Slash commands registered.');
  } catch (error) {
    console.error('Failed to register slash commands:', error);
  }
}

client.on('ready', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  if (CLIENT_ID && GUILD_ID) {
    await registerSlashCommands();
  } else {
    console.log('Set CLIENT_ID and GUILD_ID in the top of index.js to register slash commands.');
  }
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const guildId = interaction.guild.id;

  if (interaction.commandName === 'givebone') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: 'You need the Manage Messages permission to award Funny Bones.', ephemeral: true });
      return;
    }

    const targetUser = interaction.options.getUser('user');
    const newTotal = addUserPoints(guildId, targetUser.id, 1);

    await interaction.reply({
      content: `${targetUser} now has ${newTotal} Funny Bones.`,
      ephemeral: false,
    });
    return;
  }

  if (interaction.commandName === 'takebone') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: 'You need the Manage Messages permission to remove Funny Bones.', ephemeral: true });
      return;
    }

    const targetUser = interaction.options.getUser('user');
    const newTotal = addUserPoints(guildId, targetUser.id, -1);

    await interaction.reply({
      content: `${targetUser} now has ${newTotal} Funny Bones.`,
      ephemeral: false,
    });
    return;
  }

  if (interaction.commandName === 'bones') {
    const targetUser = interaction.options.getUser('user') || interaction.user;
    const points = getUserPoints(guildId, targetUser.id);

    const pointsEmbed = new EmbedBuilder()
      .setColor('#57F287')
      .setTitle(`${targetUser.username}'s Funny Bones`)
      .setDescription(`${targetUser} currently has ${points} Funny Bones.`);

    await interaction.reply({ embeds: [pointsEmbed] });
    return;
  }

  if (interaction.commandName === 'bonesboard') {
    const leaderboard = getLeaderboard(guildId);
    const leaderboardEmbed = new EmbedBuilder()
      .setColor('#FEE75C')
      .setTitle('Funny Bones Leaderboard')
      .setDescription(formatLeaderboard(interaction.guild, leaderboard));

    await interaction.reply({ embeds: [leaderboardEmbed] });
    return;
  }

  if (interaction.commandName === 'giveriotdue') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: 'You need the Manage Messages permission to award Riot Points Due.', ephemeral: true });
      return;
    }

    const targetUser = interaction.options.getUser('user');
    const amount = interaction.options.getInteger('amount');
    const newTotal = addUserRiotPointsDue(guildId, targetUser.id, amount);

    await interaction.reply({
      content: `${targetUser} now has ${newTotal} Riot Points Due.`,
      ephemeral: false,
    });
    return;
  }

  if (interaction.commandName === 'takeriotdue') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: 'You need the Manage Messages permission to remove Riot Points Due.', ephemeral: true });
      return;
    }

    const targetUser = interaction.options.getUser('user');
    const amount = interaction.options.getInteger('amount');
    const newTotal = addUserRiotPointsDue(guildId, targetUser.id, -amount);

    await interaction.reply({
      content: `${targetUser} now has ${newTotal} Riot Points Due.`,
      ephemeral: false,
    });
    return;
  }

  if (interaction.commandName === 'riotdue') {
    const targetUser = interaction.options.getUser('user') || interaction.user;
    const riotPointsDue = getUserRiotPointsDue(guildId, targetUser.id);

    const riotDueEmbed = new EmbedBuilder()
      .setColor('#C89B3C')
      .setTitle(`${targetUser.username}'s Riot Points Due`)
      .setDescription(`${targetUser} has ${riotPointsDue} Riot Points Due.`);

    await interaction.reply({ embeds: [riotDueEmbed] });
    return;
  }
});

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild || !message.content.startsWith(PREFIX)) {
    return;
  }

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift()?.toLowerCase();
  const guildId = message.guild.id;

  if (!command) return;

  if (command === 'help') {
    const helpEmbed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('Funny Bones Bot Commands')
      .setDescription('Use these commands to track Funny Bones and Riot Points Due in the server.')
      .addFields(
        { name: '!bones', value: 'Check your Funny Bones or another user\'s Funny Bones with !bones @user.', inline: false },
        { name: '!bonesboard', value: 'Show the top 10 users by Funny Bones.', inline: false },
        { name: '!givebone @user amount', value: 'Give Funny Bones to a user. Requires moderator permissions.', inline: false },
        { name: '!takebone @user amount', value: 'Remove Funny Bones from a user. Requires moderator permissions.', inline: false },
        { name: '!setbone @user amount', value: 'Set an exact total of Funny Bones for a user. Requires moderator permissions.', inline: false },
        { name: '!riotdue [@user]', value: 'Check a user\'s Riot Points Due with !riotdue @user.', inline: false },
        { name: '!giveriotdue @user amount', value: 'Give Riot Points Due to a user. Requires moderator permissions.', inline: false },
        { name: '!takeriotdue @user amount', value: 'Remove Riot Points Due from a user. Requires moderator permissions.', inline: false },
        { name: '!setriotdue @user amount', value: 'Set an exact total of Riot Points Due for a user. Requires moderator permissions.', inline: false }
      );

    message.reply({ embeds: [helpEmbed] });
    return;
  }

  if (command === 'bones') {
    const targetUser = message.mentions.users.first() || message.author;
    const points = getUserPoints(guildId, targetUser.id);

    const pointsEmbed = new EmbedBuilder()
      .setColor('#57F287')
      .setTitle(`${targetUser.username}'s Funny Bones`)
      .setDescription(`${targetUser} currently has ${points} Funny Bones.`);

    message.reply({ embeds: [pointsEmbed] });
    return;
  }

  if (command === 'bonesboard') {
    const leaderboard = getLeaderboard(guildId);
    const leaderboardEmbed = new EmbedBuilder()
      .setColor('#FEE75C')
      .setTitle('Funny Bones Leaderboard')
      .setDescription(formatLeaderboard(message.guild, leaderboard));

    message.reply({ embeds: [leaderboardEmbed] });
    return;
  }

  if (['givebone', 'takebone', 'setbone'].includes(command)) {
    if (!canManagePoints(message.member)) {
      message.reply('You need moderator permissions to manage Funny Bones.');
      return;
    }

    const targetUser = message.mentions.users.first();
    const amount = Number(args[1]);

    if (!targetUser || !amount || Number.isNaN(amount)) {
      message.reply('Use the format: !givebone @user 10 or !setbone @user 50');
      return;
    }

    if (command === 'givebone') {
      const newTotal = addUserPoints(guildId, targetUser.id, amount);
      message.reply(`${targetUser} now has ${newTotal} Funny Bones.`);
      return;
    }

    if (command === 'takebone') {
      const newTotal = addUserPoints(guildId, targetUser.id, -Math.abs(amount));
      message.reply(`${targetUser} now has ${newTotal} Funny Bones.`);
      return;
    }

    if (command === 'setbone') {
      const newTotal = setUserPoints(guildId, targetUser.id, Math.max(0, amount));
      message.reply(`${targetUser} now has ${newTotal} Funny Bones.`);
      return;
    }
  }

  if (command === 'riotdue') {
    const targetUser = message.mentions.users.first() || message.author;
    const riotPointsDue = getUserRiotPointsDue(guildId, targetUser.id);

    const riotDueEmbed = new EmbedBuilder()
      .setColor('#C89B3C')
      .setTitle(`${targetUser.username}'s Riot Points Due`)
      .setDescription(`${targetUser} has ${riotPointsDue} Riot Points Due.`);

    message.reply({ embeds: [riotDueEmbed] });
    return;
  }

  if (['giveriotdue', 'takeriotdue', 'setriotdue'].includes(command)) {
    if (!canManagePoints(message.member)) {
      message.reply('You need moderator permissions to manage Riot Points Due.');
      return;
    }

    const targetUser = message.mentions.users.first();
    const amount = Number(args[1]);

    if (!targetUser || !amount || Number.isNaN(amount)) {
      message.reply('Use the format: !giveriotdue @user 10 or !setriotdue @user 50');
      return;
    }

    if (command === 'giveriotdue') {
      const newTotal = addUserRiotPointsDue(guildId, targetUser.id, amount);
      message.reply(`${targetUser} now has ${newTotal} Riot Points Due.`);
      return;
    }

    if (command === 'takeriotdue') {
      const newTotal = addUserRiotPointsDue(guildId, targetUser.id, -Math.abs(amount));
      message.reply(`${targetUser} now has ${newTotal} Riot Points Due.`);
      return;
    }

    if (command === 'setriotdue') {
      const newTotal = setUserRiotPointsDue(guildId, targetUser.id, Math.max(0, amount));
      message.reply(`${targetUser} now has ${newTotal} Riot Points Due.`);
      return;
    }
  }

  message.reply(`Unknown command. Try !help for available commands.`);
});

if (!BOT_TOKEN || BOT_TOKEN === 'PASTE_YOUR_DISCORD_BOT_TOKEN_HERE') {
  console.error('Missing Discord bot token. Replace the placeholder in index.js.');
  process.exit(1);
}

client.login(BOT_TOKEN).catch((error) => {
  console.error('Failed to log in:', error);
  process.exit(1);
});
