CREATE TABLE `personal_flows` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`steps` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`due` text NOT NULL,
	`priority` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `saved_workspaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `personal_flows_owner` ON `personal_flows` (`organization_id`,`user_id`,`due`);--> statement-breakpoint
CREATE TABLE `personal_layouts` (
	`user_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`entity` text NOT NULL,
	`layout` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `app_users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_layout_owner` ON `personal_layouts` (`organization_id`,`user_id`,`entity`);