\getenv game_password VALLEY_DB_PASSWORD
CREATE ROLE mossbrook LOGIN PASSWORD :'game_password';
ALTER DATABASE mossbrook OWNER TO mossbrook;
