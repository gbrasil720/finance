CREATE TABLE "limite_api" (
	"chave_id" uuid PRIMARY KEY NOT NULL,
	"janela" timestamp with time zone NOT NULL,
	"n" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "limite_api" ADD CONSTRAINT "limite_api_chave_id_chave_api_id_fk" FOREIGN KEY ("chave_id") REFERENCES "public"."chave_api"("id") ON DELETE cascade ON UPDATE no action;