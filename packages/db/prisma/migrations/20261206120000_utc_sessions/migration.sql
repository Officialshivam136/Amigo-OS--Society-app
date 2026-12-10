-- All application timestamps are UTC. Belt and braces: the API client also sets timezone=UTC per connection.
ALTER ROLE amigo_app SET timezone TO 'UTC';
