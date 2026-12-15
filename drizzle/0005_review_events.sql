CREATE TABLE `review_events` (
	`organization_id` text NOT NULL,
	`record_key` text NOT NULL,
	`revision` integer NOT NULL,
	`actor_id` text NOT NULL,
	`requester_id` text NOT NULL,
	`kind` text NOT NULL,
	`reason` text NOT NULL,
	`due` text NOT NULL,
	`state` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_revision` ON `review_events` (`organization_id`,`record_key`,`revision`);