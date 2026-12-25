# Single quotes break a shell argument

quote_arg(value) must produce one POSIX shell argument whose value is unchanged. Embedded apostrophes currently break the command. Preserve spaces, metacharacters, and empty strings literally.
