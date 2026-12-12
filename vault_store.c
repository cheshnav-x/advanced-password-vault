#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "vault.h"

unsigned long long compute_hash(const char *str) {
    unsigned long long hash = 1469598103934665603ULL;
    for (size_t i = 0; str[i] != '\0'; i++) {
        hash ^= (unsigned char)str[i];
        hash *= 1099511628211ULL;
    }
    return hash;
}

static unsigned char keystream_byte(unsigned long long *state) {
    unsigned long long x = *state;
    x ^= x >> 12;
    x ^= x << 25;
    x ^= x >> 27;
    *state = x;
    return (unsigned char)((x * 2685821657736338717ULL) >> 56);
}

static void transform_bytes(unsigned char *buf, size_t len, unsigned long long master_key) {
    unsigned long long state = master_key ^ 0xA5A5A5A5A5A5A5A5ULL;
    if (state == 0ULL) {
        state = 0x9E3779B97F4A7C15ULL;
    }
    for (size_t i = 0; i < len; i++) {
        buf[i] ^= keystream_byte(&state);
    }
}

static int read_line_trimmed(char *buf, size_t size) {
    if (fgets(buf, (int)size, stdin) == NULL) {
        buf[0] = '\0';
        return -1;
    }

    size_t len = strlen(buf);
    while (len > 0 && (buf[len - 1] == '\n' || buf[len - 1] == '\r')) {
        buf[len - 1] = '\0';
        len--;
    }

    if (len == size - 1) {
        int ch;
        while ((ch = getchar()) != '\n' && ch != EOF) {
        }
    }

    return 0;
}

static void read_non_empty_field(const char *prompt, char *buf, size_t size) {
    while (1) {
        printf("%s", prompt);
        fflush(stdout);
        if (read_line_trimmed(buf, size) != 0) {
            continue;
        }
        if (buf[0] != '\0') {
            return;
        }
        printf("Input cannot be empty. Try again.\n");
    }
}

void add_entry(struct node entries[], int *count) {
    if (*count >= MAX_ENTRIES) {
        printf("Vault is full (max %d entries).\n", MAX_ENTRIES);
        return;
    }

    struct node *item = &entries[*count];
    memset(item, 0, sizeof(*item));

    read_non_empty_field("Enter platform: ", item->platform, sizeof(item->platform));
    read_non_empty_field("Enter label: ", item->label, sizeof(item->label));
    read_non_empty_field("Enter password: ", item->password, sizeof(item->password));

    item->len = (int)strlen(item->password);
    item->hash = compute_hash(item->password);

    (*count)++;
    printf("Entry added (password length: %d).\n", item->len);
}

void list_entries(const struct node entries[], int count) {
    if (count <= 0) {
        printf("No entries stored yet.\n");
        return;
    }

    printf("\n%-4s %-15s %-18s %-6s %-20s\n", "#", "PLATFORM", "LABEL", "LEN", "HASH");
    printf("--------------------------------------------------------------------\n");
    for (int i = 0; i < count; i++) {
        printf("%-4d %-15s %-18s %-6d %-20llu\n",
               i + 1,
               entries[i].platform,
               entries[i].label,
               entries[i].len,
               entries[i].hash);
    }
}

void search_entries(const struct node entries[], int count, const char *query) {
    if (count <= 0) {
        printf("No entries stored yet.\n");
        return;
    }

    int matches = 0;
    for (int i = 0; i < count; i++) {
        if (strstr(entries[i].platform, query) != NULL ||
            strstr(entries[i].label, query) != NULL) {
            if (matches == 0) {
                printf("\nMatches for \"%s\":\n", query);
            }
            printf("  %d. [%s] %s (len: %d, hash: %llu)\n",
                   i + 1,
                   entries[i].platform,
                   entries[i].label,
                   entries[i].len,
                   entries[i].hash);
            matches++;
        }
    }

    if (matches == 0) {
        printf("No entries matching \"%s\".\n", query);
    }
}

int delete_entry(struct node entries[], int *count, int index) {
    if (count == NULL || index < 0 || index >= *count) {
        return -1;
    }

    for (int i = index; i < *count - 1; i++) {
        entries[i] = entries[i + 1];
    }
    (*count)--;
    memset(&entries[*count], 0, sizeof(struct node));
    return 0;
}

int save_vault(const char *filename, const struct node entries[], int count, unsigned long long master_key) {
    if (filename == NULL || count < 0 || count > MAX_ENTRIES) {
        return -1;
    }

    FILE *fp = fopen(filename, "wb");
    if (fp == NULL) {
        perror("save_vault");
        return -1;
    }

    if (fwrite(&count, sizeof(int), 1, fp) != 1) {
        perror("save_vault (write count)");
        fclose(fp);
        return -1;
    }

    if (count > 0) {
        size_t bytes_len = sizeof(struct node) * (size_t)count;
        unsigned char *cipher = malloc(bytes_len);
        if (cipher == NULL) {
            perror("save_vault (malloc)");
            fclose(fp);
            return -1;
        }

        memcpy(cipher, entries, bytes_len);
        transform_bytes(cipher, bytes_len, master_key);

        if (fwrite(cipher, 1, bytes_len, fp) != bytes_len) {
            perror("save_vault (write entries)");
            free(cipher);
            fclose(fp);
            return -1;
        }

        memset(cipher, 0, bytes_len);
        free(cipher);
    }

    if (fclose(fp) != 0) {
        perror("save_vault (close)");
        return -1;
    }

    return 0;
}

int save_vault_atomic(const char *filename, const struct node entries[], int count, unsigned long long master_key) {
    if (filename == NULL || count < 0 || count > MAX_ENTRIES) {
        return -1;
    }

    char tmp_name[256];
    int written = snprintf(tmp_name, sizeof(tmp_name), "%s.tmp", filename);
    if (written < 0 || (size_t)written >= sizeof(tmp_name)) {
        fprintf(stderr, "save_vault_atomic: filename too long.\n");
        return -1;
    }

    if (save_vault(tmp_name, entries, count, master_key) != 0) {
        remove(tmp_name);
        return -1;
    }

#ifdef _WIN32
    remove(filename);
#endif

    if (rename(tmp_name, filename) != 0) {
        perror("save_vault_atomic (rename)");
        remove(tmp_name);
        return -1;
    }

    return 0;
}

int load_vault(const char *filename, struct node entries[], int *count, unsigned long long master_key) {
    *count = 0;
    memset(entries, 0, sizeof(struct node) * MAX_ENTRIES);

    FILE *fp = fopen(filename, "rb");
    if (fp == NULL) {
        return 0;
    }

    int file_count = 0;
    if (fread(&file_count, sizeof(int), 1, fp) != 1) {
        perror("load_vault (read count)");
        fclose(fp);
        return -1;
    }

    if (file_count < 0 || file_count > MAX_ENTRIES) {
        fprintf(stderr, "Invalid entry count (%d) in vault file.\n", file_count);
        fclose(fp);
        return -1;
    }

    if (file_count > 0) {
        size_t bytes_len = sizeof(struct node) * (size_t)file_count;
        unsigned char *cipher = malloc(bytes_len);
        if (cipher == NULL) {
            perror("load_vault (malloc)");
            fclose(fp);
            return -1;
        }

        if (fread(cipher, 1, bytes_len, fp) != bytes_len) {
            perror("load_vault (read entries)");
            free(cipher);
            fclose(fp);
            return -1;
        }

        transform_bytes(cipher, bytes_len, master_key);
        memcpy(entries, cipher, bytes_len);
        memset(cipher, 0, bytes_len);
        free(cipher);

        *count = file_count;
    }

    if (fclose(fp) != 0) {
        perror("load_vault (close)");
        return -1;
    }

    return 0;
}