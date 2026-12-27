CREATE TABLE `auth_account` (
	`id` varchar(64) NOT NULL,
	`accountId` varchar(255) NOT NULL,
	`providerId` varchar(255) NOT NULL,
	`userId` varchar(64) NOT NULL,
	`accessToken` text,
	`refreshToken` text,
	`idToken` text,
	`accessTokenExpiresAt` timestamp,
	`refreshTokenExpiresAt` timestamp,
	`scope` text,
	`password` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `auth_account_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `auth_session` (
	`id` varchar(64) NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`token` varchar(255) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`ipAddress` text,
	`userAgent` text,
	`userId` varchar(64) NOT NULL,
	CONSTRAINT `auth_session_id` PRIMARY KEY(`id`),
	CONSTRAINT `auth_session_token_unique` UNIQUE(`token`)
);
--> statement-breakpoint
CREATE TABLE `auth_user` (
	`id` varchar(64) NOT NULL,
	`name` text NOT NULL,
	`email` varchar(255) NOT NULL,
	`emailVerified` boolean NOT NULL DEFAULT false,
	`image` text,
	`role` varchar(20) NOT NULL DEFAULT 'fan',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `auth_user_id` PRIMARY KEY(`id`),
	CONSTRAINT `auth_user_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `auth_verification` (
	`id` varchar(64) NOT NULL,
	`identifier` varchar(255) NOT NULL,
	`value` text NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `auth_verification_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `balls` (
	`seq` int AUTO_INCREMENT NOT NULL,
	`matchId` varchar(32) NOT NULL,
	`cycle` int NOT NULL,
	`innings` int NOT NULL,
	`over` int NOT NULL,
	`ballNo` int NOT NULL,
	`batter` varchar(80) NOT NULL,
	`bowler` varchar(80) NOT NULL,
	`batterRuns` int NOT NULL DEFAULT 0,
	`extras` int NOT NULL DEFAULT 0,
	`totalRuns` int NOT NULL DEFAULT 0,
	`isWicket` boolean NOT NULL DEFAULT false,
	`isLegal` boolean NOT NULL DEFAULT true,
	`extraType` varchar(12),
	`commentary` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `balls_seq` PRIMARY KEY(`seq`)
);
--> statement-breakpoint
CREATE TABLE `chat_messages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`matchId` varchar(32) NOT NULL,
	`userId` varchar(64) NOT NULL,
	`userName` varchar(100) NOT NULL,
	`text` varchar(280) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `matches` (
	`id` varchar(32) NOT NULL,
	`homeTeam` varchar(80) NOT NULL,
	`awayTeam` varchar(80) NOT NULL,
	`homeAbbr` varchar(8) NOT NULL,
	`awayAbbr` varchar(8) NOT NULL,
	`status` enum('live','finished') NOT NULL DEFAULT 'live',
	`innings` int NOT NULL DEFAULT 1,
	`cycle` int NOT NULL DEFAULT 1,
	`runs` int NOT NULL DEFAULT 0,
	`wickets` int NOT NULL DEFAULT 0,
	`legalBalls` int NOT NULL DEFAULT 0,
	`oversLimit` int NOT NULL DEFAULT 20,
	`targetRuns` int,
	`currentOverRuns` int NOT NULL DEFAULT 0,
	`currentOverStarted` boolean NOT NULL DEFAULT false,
	`striker` varchar(80) NOT NULL DEFAULT 'R. Sharma',
	`nonStriker` varchar(80) NOT NULL DEFAULT 'S. Gill',
	`bowler` varchar(80) NOT NULL DEFAULT 'P. Cummins',
	`lastBallSeq` int NOT NULL DEFAULT 0,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `matches_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `predictions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`matchId` varchar(32) NOT NULL,
	`cycle` int NOT NULL,
	`innings` int NOT NULL,
	`over` int NOT NULL,
	`userId` varchar(64) NOT NULL,
	`userName` varchar(100) NOT NULL,
	`bucket` enum('0-5','6-10','11+') NOT NULL,
	`points` int NOT NULL DEFAULT 0,
	`scored` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `predictions_id` PRIMARY KEY(`id`),
	CONSTRAINT `prediction_one_per_over` UNIQUE(`matchId`,`cycle`,`innings`,`over`,`userId`)
);
--> statement-breakpoint
ALTER TABLE `auth_account` ADD CONSTRAINT `auth_account_userId_auth_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `auth_user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `auth_session` ADD CONSTRAINT `auth_session_userId_auth_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `auth_user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `balls` ADD CONSTRAINT `balls_matchId_matches_id_fk` FOREIGN KEY (`matchId`) REFERENCES `matches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_matchId_matches_id_fk` FOREIGN KEY (`matchId`) REFERENCES `matches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_userId_auth_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `auth_user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `predictions` ADD CONSTRAINT `predictions_matchId_matches_id_fk` FOREIGN KEY (`matchId`) REFERENCES `matches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `predictions` ADD CONSTRAINT `predictions_userId_auth_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `auth_user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `auth_account_user_idx` ON `auth_account` (`userId`);--> statement-breakpoint
CREATE INDEX `auth_session_user_idx` ON `auth_session` (`userId`);--> statement-breakpoint
CREATE INDEX `auth_verification_identifier_idx` ON `auth_verification` (`identifier`);--> statement-breakpoint
CREATE INDEX `balls_match_seq_idx` ON `balls` (`matchId`,`seq`);--> statement-breakpoint
CREATE INDEX `balls_match_over_idx` ON `balls` (`matchId`,`cycle`,`innings`,`over`);--> statement-breakpoint
CREATE INDEX `chat_match_id_idx` ON `chat_messages` (`matchId`,`id`);--> statement-breakpoint
CREATE INDEX `prediction_leaderboard_idx` ON `predictions` (`matchId`,`userId`);