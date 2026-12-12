#ifndef VAULT_H
#define VAULT_H

#define MAX_ENTRIES 100

struct node {
    char label[51];
    char password[51];
    char platform[51];
    int len;
    unsigned long long hash;
};

unsigned long long compute_hash(const char *str);
void add_entry(struct node entries[], int *count);
void list_entries(const struct node entries[], int count);
void search_entries(const struct node entries[], int count, const char *query);
int delete_entry(struct node entries[], int *count, int index);
int save_vault(const char *filename, const struct node entries[], int count, unsigned long long master_key);
int save_vault_atomic(const char *filename, const struct node entries[], int count, unsigned long long master_key);
int load_vault(const char *filename, struct node entries[], int *count, unsigned long long master_key);

#endif /* VAULT_H */