// Root-side launcher for the example broker only. Never install setuid.
// Install: cc -O2 -Wall -Wextra -Werror example-filter.c -o example-filter
#define _GNU_SOURCE
#include <errno.h>
#include <linux/bpf.h>
#include <net/if.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

static int pin(const char *path, unsigned index, enum bpf_attach_type hook) {
    // return skb->{ingress_ifindex,ifindex} == index; unknown devices drop.
    const int offset = hook == BPF_CGROUP_INET_INGRESS
        ? offsetof(struct __sk_buff, ingress_ifindex)
        : offsetof(struct __sk_buff, ifindex);
    const struct bpf_insn code[] = {
        { BPF_LDX | BPF_MEM | BPF_W, 2, 1, offset, 0 },
        { BPF_ALU64 | BPF_MOV | BPF_K, 0, 0, 0, 0 },
        { BPF_JMP | BPF_JNE | BPF_K, 2, 0, 1, (int)index },
        { BPF_ALU64 | BPF_MOV | BPF_K, 0, 0, 0, 1 },
        { BPF_JMP | BPF_EXIT, 0, 0, 0, 0 },
    };
    union bpf_attr load = {
        .prog_type = BPF_PROG_TYPE_CGROUP_SKB, .expected_attach_type = hook,
        .insns = (uintptr_t)code, .insn_cnt = sizeof(code) / sizeof(*code),
        .license = (uintptr_t)"GPL", .prog_name = "odd_example",
    };
    int fd = syscall(SYS_bpf, BPF_PROG_LOAD, &load, sizeof(load));
    if (fd < 0) return -1;
    union bpf_attr obj = { .pathname = (uintptr_t)path, .bpf_fd = fd };
    int result = syscall(SYS_bpf, BPF_OBJ_PIN, &obj, sizeof(obj));
    close(fd);
    return result;
}

int main(int argc, char **argv) {
    unsigned index = if_nametoindex("eth0");
    char dir[] = "/sys/fs/bpf/odd-example-XXXXXX";
    char in[sizeof(dir)+4], out[sizeof(dir)+5], ingress[128], egress[128];
    int result = 125, status;
    if (argc < 2 || !index || geteuid() || !mkdtemp(dir)) return result;
    snprintf(in, sizeof(in), "%s/in", dir);
    snprintf(out, sizeof(out), "%s/out", dir);
    snprintf(ingress, sizeof(ingress), "--property=IPIngressFilterPath=%s", in);
    snprintf(egress, sizeof(egress), "--property=IPEgressFilterPath=%s", out);
    if (pin(in, index, BPF_CGROUP_INET_INGRESS) || pin(out, index, BPF_CGROUP_INET_EGRESS))
        goto cleanup;
    pid_t pid = fork();
    if (pid == 0) {
        char **args = calloc(argc + 3, sizeof(*args));
        if (!args) _exit(125);
        args[0] = "/usr/bin/systemd-run";
        args[1] = ingress;
        args[2] = egress;
        for (int i = 1; i < argc; ++i) args[i+2] = argv[i];
        execv(args[0], args);
        _exit(125);
    }
    if (pid < 0) goto cleanup;
    close(STDIN_FILENO);
    close(STDOUT_FILENO);
    while (waitpid(pid, &status, 0) < 0) if (errno != EINTR) goto cleanup;
    if (WIFEXITED(status)) result = WEXITSTATUS(status);
cleanup:
    unlink(in);
    unlink(out);
    return rmdir(dir) ? 125 : result;
}
