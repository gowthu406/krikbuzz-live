CREATE TABLE IF NOT EXISTS `favourite_players` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` varchar(64) NOT NULL,
	`playerId` varchar(64) NOT NULL,
	`playerName` varchar(120) NOT NULL,
	`country` varchar(80),
	`role` varchar(80),
	`playerImg` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `favourite_players_id` PRIMARY KEY(`id`),
	CONSTRAINT `fav_player_user_unique` UNIQUE(`userId`,`playerId`),
	INDEX `fav_player_user_idx` (`userId`),
	CONSTRAINT `favourite_players_userId_auth_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `auth_user`(`id`) ON DELETE cascade ON UPDATE no action
);
