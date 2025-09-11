import {
    Client,
    GatewayIntentBits,
    REST,
    Routes,
    SlashCommandBuilder,
    ChannelType,
    PermissionFlagsBits,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    EmbedBuilder,
} from "discord.js";
import dotenv from "dotenv";
dotenv.config();

import "./keep_alive.js"; // <--- ide kell

import {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    getVoiceConnection,
} from "@discordjs/voice";
import ytdl from "ytdl-core";
// **ÚJ**: YouTube keresés cím alapján
import yts from "yt-search";

// Bot inicializálása
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates, // <--- szükséges a voice funkcióhoz
    ],
});

let ticketCounter = 0; // Hibajegyek számlálója

// Slash parancsok létrehozása
const commands = [
    new SlashCommandBuilder()
        .setName("say")
        .setDescription("A bot kimondja, amit írsz.")
        .addStringOption((option) =>
            option
                .setName("szoveg")
                .setDescription("Ide írd be az üzenetet")
                .setRequired(true),
        )
        .addChannelOption((option) =>
            option
                .setName("csatorna")
                .setDescription("Melyik csatornába írja a bot")
                .addChannelTypes(ChannelType.GuildText)
                .setRequired(false),
        )
        .toJSON(),

    new SlashCommandBuilder()
        .setName("moderate")
        .setDescription("Felhasználó moderálása")
        .addUserOption((option) =>
            option
                .setName("felhasznalo")
                .setDescription("Kit szeretnél moderálni")
                .setRequired(true),
        )
        .addStringOption((option) =>
            option
                .setName("mukodes")
                .setDescription("Kick, Ban, Mute, TempMute, TempBan")
                .setRequired(true)
                .addChoices(
                    { name: "Kick", value: "kick" },
                    { name: "Ban", value: "ban" },
                    { name: "Mute", value: "mute" },
                    { name: "TempMute", value: "tempmute" },
                    { name: "TempBan", value: "tempban" },
                ),
        )
        .addStringOption((option) =>
            option
                .setName("indok")
                .setDescription("Miért történik a moderáció?")
                .setRequired(true),
        )
        .addStringOption((option) =>
            option
                .setName("idokoz")
                .setDescription("Időtartam percben (csak temp esetén)")
                .setRequired(false),
        )
        .toJSON(),

    new SlashCommandBuilder()
        .setName("ellenorzes")
        .setDescription("Elindít egy konzol-szerű ellenőrzést")
        .toJSON(),

    // **ÚJ: Zenelejátszás parancs**
    new SlashCommandBuilder()
        .setName("play")
        .setDescription("Lejátszik zenét YouTube URL alapján voice csatornán")
        .addStringOption((option) =>
            option
                .setName("url")
                .setDescription("YouTube videó URL")
                .setRequired(true),
        )
        .toJSON(),
];

// Ready event
client.once("ready", async () => {
    console.log(`✅ Bejelentkezve mint ${client.user.tag}`);

    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    let ticketChannel = guild.channels.cache.find(
        (c) => c.name === "hibajegyek" && c.type === ChannelType.GuildText,
    );
    if (!ticketChannel) {
        ticketChannel = await guild.channels.create({
            name: "hibajegyek",
            type: ChannelType.GuildText,
            permissionOverwrites: [
                {
                    id: guild.roles.everyone,
                    allow: [
                        "ViewChannel",
                        "SendMessages",
                        "ReadMessageHistory",
                    ],
                },
            ],
        });
    }

    const embed = new EmbedBuilder()
        .setColor(0x2f3136)
        .setTitle("Hibajegy")
        .setDescription(
            "Hibajegy lekéréshez | 📩\n(Amennyiben feleslegesen nyitsz 1 nap némítás.)",
        )
        .setFooter({ text: "készitette: Mr_Anonymous" });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("open_ticket")
            .setLabel("Hibajegy nyitás")
            .setStyle(ButtonStyle.Success)
            .setEmoji("📩"),
    );

    ticketChannel.send({ embeds: [embed], components: [row] });
});

// Ping kezelés
client.on("messageCreate", async (message) => {
    if (message.author.bot) return;
    if (message.mentions.has(client.user))
        message.channel.send("Aktív vagyok!");
});

// Slash parancsok és gombok kezelése
client.on("interactionCreate", async (interaction) => {
    // /say parancs
    if (interaction.isChatInputCommand() && interaction.commandName === "say") {
        const text = interaction.options.getString("szoveg");
        let channel =
            interaction.options.getChannel("csatorna") || interaction.channel;
        if (
            !channel
                .permissionsFor(interaction.guild.members.me)
                .has(PermissionFlagsBits.SendMessages)
        ) {
            return interaction.reply({
                content: "🚫 Nem tudok üzenetet küldeni ebbe a csatornába!",
                ephemeral: true,
            });
        }
        try {
            await channel.send({ content: text });
            await interaction.reply({
                content: `✅ Üzenet elküldve ide: ${channel}`,
                ephemeral: true,
            });
        } catch (err) {
            console.error(err);
            await interaction.reply({
                content: "🚨 Hiba történt az üzenet küldése közben!",
                ephemeral: true,
            });
        }
    }

    // /moderate parancs
    if (
        interaction.isChatInputCommand() &&
        interaction.commandName === "moderate"
    ) {
        const member = interaction.options.getMember("felhasznalo");
        const mukodes = interaction.options.getString("mukodes");
        const indok = interaction.options.getString("indok");
        const idokoz = interaction.options.getString("idokoz");

        if (!member)
            return interaction.reply({
                content: "🚫 Felhasználó nem található!",
                ephemeral: true,
            });

        const embed = new EmbedBuilder()
            .setColor(0xff0000)
            .setTitle("⚠️ Moderáció")
            .addFields(
                { name: "Felhasználó", value: `${member}` },
                { name: "Művelet", value: mukodes },
                { name: "Indok", value: indok },
            )
            .setTimestamp();

        try {
            switch (mukodes) {
                case "kick":
                    await member.kick(indok);
                    await interaction.reply({ embeds: [embed] });
                    await interaction.channel.send(
                        `👢 ${member.user.tag} ki lett rúgva. Indok: ${indok}`,
                    );
                    break;
                case "ban":
                    await member.ban({ reason: indok });
                    await interaction.reply({ embeds: [embed] });
                    await interaction.channel.send(
                        `🔨 ${member.user.tag} ki lett tiltva. Indok: ${indok}`,
                    );
                    break;
                case "mute":
                    await member.timeout(60 * 60 * 1000, indok);
                    await interaction.reply({ embeds: [embed] });
                    await interaction.channel.send(
                        `🔇 ${member.user.tag} némítva lett 1 órára. Indok: ${indok}`,
                    );
                    break;
                case "tempmute":
                    if (!idokoz)
                        return interaction.reply({
                            content: "🚫 Adj meg időt percben!",
                            ephemeral: true,
                        });
                    await member.timeout(parseInt(idokoz) * 60 * 1000, indok);
                    await interaction.reply({ embeds: [embed] });
                    await interaction.channel.send(
                        `⏳🔇 ${member.user.tag} némítva lett ${idokoz} percre. Indok: ${indok}`,
                    );
                    break;
                case "tempban":
                    if (!idokoz)
                        return interaction.reply({
                            content: "🚫 Adj meg időt percben!",
                            ephemeral: true,
                        });
                    await member.ban({ reason: indok });
                    await interaction.reply({ embeds: [embed] });
                    await interaction.channel.send(
                        `⏳🔨 ${member.user.tag} kitiltva lett ${idokoz} percre. Indok: ${indok}`,
                    );
                    setTimeout(
                        async () => {
                            await interaction.guild.members.unban(
                                member.id,
                                "TempBan lejárt",
                            );
                            interaction.channel.send(
                                `✅ ${member.user.tag} tiltása lejárt.`,
                            );
                        },
                        parseInt(idokoz) * 60 * 1000,
                    );
                    break;
                default:
                    interaction.reply({
                        content: "🚫 Ismeretlen művelet!",
                        ephemeral: true,
                    });
            }
        } catch (err) {
            console.error(err);
            interaction.reply({
                content: "🚨 Hiba történt a moderáció során!",
                ephemeral: true,
            });
        }
    }

    // /ellenorzes parancs
    if (
        interaction.isChatInputCommand() &&
        interaction.commandName === "ellenorzes"
    ) {
        await interaction.reply({
            content: "🔍 Ellenőrzés indítása...",
            ephemeral: false,
        });

        const message = await interaction.fetchReply();

        async function runCheckCycle() {
            let steps = [
                "[INFO] Rendszer inicializálása...",
                "[INFO] Konfigurációk betöltése...",
                "[INFO] Modulok ellenőrzése...",
                "[INFO] Adatbázis kapcsolat tesztelése...",
                "[INFO] Folyamat futtatása...",
                "[INFO] Ellenőrzés 25%...",
                "[INFO] Ellenőrzés 40%...",
                "[INFO] Ellenőrzés 55%...",
                "[WARNING] Kisebb eltérés észlelve, próbálkozás újra...",
                "[INFO] Ellenőrzés 60%...",
                "[INFO] Ellenőrzés 70%...",
                "[ERROR] Kritikus hiba a modulban!",
                "[INFO] Újrapróbálkozás indítása...",
                "[INFO] Rendszer újraindul...",
                "[INFO] Ellenőrzés újraindítva...",
            ];

            let idx = 0;

            return new Promise((resolve) => {
                let interval = setInterval(async () => {
                    if (idx < steps.length) {
                        await message.edit(`\`\`\`fix\n${steps[idx]}\n\`\`\``);
                        idx++;
                    } else {
                        clearInterval(interval);
                        resolve();
                    }
                }, 8000); // kb. 8 mp lépésenként -> 15 lépés = ~2 perc
            });
        }

        async function startLoop() {
            while (true) {
                await runCheckCycle();
            }
        }

        startLoop();
    }

    // /play parancs (új)
    if (
        interaction.isChatInputCommand() &&
        interaction.commandName === "play"
    ) {
        const search = interaction.options.getString("url"); // itt most már a zene címe
        const member = interaction.member;

        if (!member.voice.channel) {
            return interaction.reply({
                content: "🚫 Előbb csatlakozz egy voice csatornába!",
                ephemeral: true,
            });
        }

        try {
            // YouTube keresés
            const r = await yts(search);
            if (!r || !r.videos || r.videos.length === 0)
                return interaction.reply({
                    content: "🚫 Nem találtam zenét ezzel a címmel!",
                    ephemeral: true,
                });

            const video = r.videos[0]; // legjobb találat
            const url = video.url;

            const connection = joinVoiceChannel({
                channelId: member.voice.channel.id,
                guildId: member.guild.id,
                adapterCreator: member.guild.voiceAdapterCreator,
            });

            const stream = ytdl(url, { filter: "audioonly" });
            const resource = createAudioResource(stream);
            const player = createAudioPlayer();

            player.play(resource);
            connection.subscribe(player);

            player.on(AudioPlayerStatus.Idle, () => {
                connection.destroy();
            });

            await interaction.reply(`🎵 Lejátszás: **${video.title}**`);
        } catch (err) {
            console.error(err);
            await interaction.reply({
                content: "🚨 Hiba történt a zene lejátszása közben!",
                ephemeral: true,
            });
        }
    }

    // Ticket gombok és modal kezelése
    if (interaction.isButton()) {
        if (interaction.customId === "open_ticket") {
            const modal = new ModalBuilder()
                .setCustomId("ticket_modal")
                .setTitle("Hibajegy megnyitása");
            const reasonInput = new TextInputBuilder()
                .setCustomId("ticket_reason")
                .setLabel("Azért nyitok hibajegyet mert...")
                .setStyle(TextInputStyle.Paragraph)
                .setRequired(true);
            const row = new ActionRowBuilder().addComponents(reasonInput);
            modal.addComponents(row);
            await interaction.showModal(modal);
        }
        if (interaction.customId.startsWith("close_ticket_")) {
            await interaction.reply({
                content: "Biztos zárod?",
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(
                                "confirm_close_" +
                                    interaction.customId.split("_")[2],
                            )
                            .setLabel("Igen")
                            .setStyle(ButtonStyle.Success),
                        new ButtonBuilder()
                            .setCustomId(
                                "cancel_close_" +
                                    interaction.customId.split("_")[2],
                            )
                            .setLabel("Nem")
                            .setStyle(ButtonStyle.Danger),
                    ),
                ],
                ephemeral: true,
            });
        }
        if (interaction.customId.startsWith("confirm_close_")) {
            const channelId = interaction.customId.split("_")[2];
            const channel = interaction.guild.channels.cache.get(channelId);
            if (channel) {
                await channel.send("Hibajegy zárása.");
                await channel.delete();
            }
        }
        if (interaction.customId.startsWith("cancel_close_")) {
            await interaction.update({
                content: "A hibajegy nem lett lezárva.",
                components: [],
            });
        }
    }

    if (
        interaction.isModalSubmit() &&
        interaction.customId === "ticket_modal"
    ) {
        ticketCounter++;
        const reason = interaction.fields.getTextInputValue("ticket_reason");
        const guild = interaction.guild;
        const user = interaction.user;

        const ticketChannel = await guild.channels.create({
            name: `hibajegy-${ticketCounter.toString().padStart(3, "0")}`,
            type: ChannelType.GuildText,
            parent: "1314617470795124817",
            permissionOverwrites: [
                { id: guild.roles.everyone, deny: ["ViewChannel"] },
                {
                    id: user.id,
                    allow: [
                        "ViewChannel",
                        "SendMessages",
                        "ReadMessageHistory",
                    ],
                },
                {
                    id: "1411015843843670026",
                    allow: [
                        "ViewChannel",
                        "SendMessages",
                        "ReadMessageHistory",
                    ],
                },
                {
                    id: "1311034898043109456",
                    allow: [
                        "ViewChannel",
                        "SendMessages",
                        "ReadMessageHistory",
                    ],
                },
            ],
        });

        await ticketChannel.send(
            `${user} | Üdv! A support egyik tagja nem sokára válaszol. Addig szíves türelmed!`,
        );

        const reasonEmbed = new EmbedBuilder()
            .setColor(0x2f3136)
            .setTitle("📋 Indok")
            .setDescription(reason);
        const closeRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("close_ticket_" + ticketChannel.id)
                .setLabel("Zárás")
                .setStyle(ButtonStyle.Danger),
        );

        await ticketChannel.send({
            embeds: [reasonEmbed],
            components: [closeRow],
        });
        await interaction.reply({
            content: `✅ Hibajegy létrehozva: ${ticketChannel}`,
            ephemeral: true,
        });
    }
});

// Parancsok regisztrálása CSAK a megadott szerverre
const rest = new REST({ version: "10" }).setToken(process.env.TOKEN);
(async () => {
    try {
        await rest.put(
            Routes.applicationGuildCommands(
                process.env.CLIENT_ID,
                process.env.GUILD_ID,
            ),
            { body: commands },
        );
        console.log("✅ Parancsok frissítve!");
    } catch (error) {
        console.error(error);
    }
})();

client.login(process.env.TOKEN);
