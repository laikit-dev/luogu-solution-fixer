export const SAMPLE_LUOGU_SOLUTION = `# 题解示例：最短路与二次方程判别式

蒟蒻的第一篇题解，求管理员大大通过！

##题目分析

给定一张包含 $ n $ 个点、$ m $ 条边的无向图,我们需要判断图是否联通,并跑一遍 $Dijkstra$ 求出最短路。当边权满足 $w <= 10^5$ 且路径权值和对 $p$ 取模为 $sum % p$ 时,我们就可以进行状态转义。

对于方程 $ax^2 + bx + c = 0$，其判别式为 $\\delta = b^2 - 4ac$ 。当判别式非负时，根为：
$$x = (\\frac{-b + \\sqrt{\\delta}}{2a})$$

设序列长度为 $n$，第 $1, 2, \\cdots, n$ 项满足 $a_i \\le max(b_i, c_i)$，时间复杂度为 $O(n log n)$

* 使用 dijkstra 算法维护优先队列
* 统计每个联通块内的前缀合
## 实现细节

注意下面代码块中的 \`a<=b\` 和 \`dp[i]\` 不应该被格式规则修改：

\`\`\`cpp
#include <iostream>
using namespace std;

int main() {
    int a = 1, b = 2;
    if (a <= b && a % 2 == 1) {
        cout << "Hello,world!" << endl;
    }
    return 0;
}
\`\`\`

欢迎参考[原题链接](https://www.luogu.com.cn/problem/P4779)，点个赞吧
`;
