#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "vault.h"

static void clear_stdin_line(void) {
    int ch;
    while ((ch = getchar()) != '\n' && ch != EOF) {
    }
}

static int passvalidate(const char *pass) {
    int len = 0, upper = 0, lower = 0, number = 0, special = 0;
    for (int i = 0; pass[i] != '\0'; i++) {
        len++;
        if (pass[i] >= 'A' && pass[i] <= 'Z') {
            upper++;
        } else if (pass[i] >= 'a' && pass[i] <= 'z') {
            lower++;
        } else if (pass[i] >= '0' && pass[i] <= '9') {
            number++;
        } else {
            special++;
        }
    }
    if (len < 8 || upper == 0 || lower == 0 || number == 0 || special == 0) {
        return -1;
    }
    return 0;
}

int main(void) {
    srand((unsigned int)time(NULL));

    char lg = '\0';
    char upass[51] = {0};
    char master_pass[51] = {0};

    while (1) {
        printf("\nWelcome!\nSign up (s) / Login (l): ");
        fflush(stdout);
        if (scanf(" %c", &lg) != 1) {
            clear_stdin_line();
            continue;
        }
        clear_stdin_line();

        if (lg == 's') {
            char umail[51];
            while (1) {
                printf("Enter your email address: ");
                fflush(stdout);
                if (scanf(" %50s", umail) != 1) {
                    clear_stdin_line();
                    continue;
                }
                clear_stdin_line();

                int otp = (rand() % 900000) + 100000;
                int uotp = 0;
                printf("[Simulated OTP sent to %s: %d]\nEnter verification code: ", umail, otp);
                fflush(stdout);
                if (scanf("%d", &uotp) != 1) {
                    printf("Invalid code format.\n");
                    clear_stdin_line();
                    continue;
                }
                clear_stdin_line();

                if (uotp != otp) {
                    printf("Invalid code. Try again.\n");
                    continue;
                }

                printf("Email verified.\n");
                while (1) {
                    printf("Enter master password (8+ chars, upper, lower, digit, special): ");
                    fflush(stdout);
                    if (scanf(" %50s", upass) != 1) {
                        clear_stdin_line();
                        continue;
                    }
                    clear_stdin_line();

                    if (passvalidate(upass) == 0) {
                        snprintf(master_pass, sizeof(master_pass), "%s", upass);
                        printf("Master password set.\n");
                        break;
                    } else {
                        char mch = 'n';
                        printf("Weak password. Edit email (%s)? (y/n): ", umail);
                        fflush(stdout);
                        scanf(" %c", &mch);
                        clear_stdin_line();
                        if (mch == 'y') {
                            break;
                        }
                    }
                }

                if (master_pass[0] != '\0') {
                    break;
                }
            }
            if (master_pass[0] != '\0') {
                break;
            }
        } else if (lg == 'l') {
            char lmail[51];
            printf("Enter your email address: ");
            fflush(stdout);
            if (scanf(" %50s", lmail) != 1) {
                clear_stdin_line();
                continue;
            }
            clear_stdin_line();

            printf("Enter your master password: ");
            fflush(stdout);
            if (scanf(" %50s", upass) != 1) {
                clear_stdin_line();
                continue;
            }
            clear_stdin_line();

            if (passvalidate(upass) == 0) {
                snprintf(master_pass, sizeof(master_pass), "%s", upass);
                printf("Logged in as %s.\n", lmail);
                break;
            } else {
                printf("Invalid password format.\n");
            }
        } else {
            printf("Invalid option.\n");
        }
    }

    unsigned long long master_key = compute_hash(master_pass);
    struct node entries[MAX_ENTRIES];
    int count = 0;

    load_vault("vault.dat", entries, &count, master_key);

    while (1) {
        int choice = 0;
        printf("\n=== Password Vault (%d/%d) ===\n", count, MAX_ENTRIES);
        printf("1. Add Entry\n");
        printf("2. List Entries\n");
        printf("3. Search Entries\n");
        printf("4. Delete Entry\n");
        printf("5. Save Vault (Atomic)\n");
        printf("6. Load Vault\n");
        printf("7. Exit\n");
        printf("Choice: ");
        fflush(stdout);

        if (scanf("%d", &choice) != 1) {
            printf("Please enter a number.\n");
            clear_stdin_line();
            continue;
        }
        clear_stdin_line();

        switch (choice) {
            case 1:
                add_entry(entries, &count);
                break;
            case 2:
                list_entries(entries, count);
                break;
            case 3: {
                char query[51];
                printf("Search platform or label: ");
                fflush(stdout);
                if (scanf(" %50s", query) == 1) {
                    clear_stdin_line();
                    search_entries(entries, count, query);
                } else {
                    clear_stdin_line();
                }
                break;
            }
            case 4: {
                int idx = 0;
                list_entries(entries, count);
                if (count > 0) {
                    printf("Enter entry # to delete: ");
                    fflush(stdout);
                    if (scanf("%d", &idx) == 1) {
                        clear_stdin_line();
                        if (delete_entry(entries, &count, idx - 1) == 0) {
                            printf("Entry deleted.\n");
                        } else {
                            printf("Invalid entry number.\n");
                        }
                    } else {
                        clear_stdin_line();
                    }
                }
                break;
            }
            case 5: {
                char filename[100];
                printf("Filename [vault.dat]: ");
                fflush(stdout);
                if (scanf(" %99s", filename) == 1) {
                    clear_stdin_line();
                    if (save_vault_atomic(filename, entries, count, master_key) == 0) {
                        printf("Saved atomically to %s.\n", filename);
                    } else {
                        printf("Save failed.\n");
                    }
                } else {
                    clear_stdin_line();
                }
                break;
            }
            case 6: {
                char filename[100];
                printf("Filename [vault.dat]: ");
                fflush(stdout);
                if (scanf(" %99s", filename) == 1) {
                    clear_stdin_line();
                    if (load_vault(filename, entries, &count, master_key) == 0) {
                        printf("Loaded %d entries from %s.\n", count, filename);
                    } else {
                        printf("Load failed.\n");
                    }
                } else {
                    clear_stdin_line();
                }
                break;
            }
            case 7:
                memset(master_pass, 0, sizeof(master_pass));
                memset(upass, 0, sizeof(upass));
                return 0;
            default:
                printf("Invalid choice.\n");
        }
    }
}