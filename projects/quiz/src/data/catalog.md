# Group theory 小考

範圍是 cyclic group 和 Lagrange's theorem。填空題只寫數字。

## 1. 下列哪個 group 是 cyclic group？
- (x) $\mathbb{Z}_6$
- ( ) $S_3$
- ( ) $\mathbb{Z}_2 \times \mathbb{Z}_2$
- ( ) $D_4$

## 2. 下列哪些是 abelian group？
- [x] $\mathbb{Z}_4$
- [ ] $D_4$
- [x] $\mathbb{Z}_2 \times \mathbb{Z}_2$
- [ ] $S_3$

## 3. $\mathbb{Z}_{12}$ 有 ____ 個 generator，其中最小的正整數是 ____。

### 答案
1. 4
2. 1

## 4. 證明每個 cyclic group 都是 abelian group。

### 答案
Let $G = \langle g \rangle$ and $a = g^i$, $b = g^j$. Then $ab = g^{i+j} = g^{j+i} = ba$, so $G$ is abelian.

## 5. 下面的程式計算 $a$ 在 $\mathbb{Z}_n$ 裡的 order。執行後會印出什麼？

```python
def order(a, n):
    k, total = 1, a % n
    while total != 0:
        total = (total + a) % n
        k += 1
    return k

print(order(4, 10))
```

- ( ) 2
- ( ) 4
- (x) 5
- ( ) 10

## 6. 填入 $\mathbb{Z}_6$ 每個元素的 order。

| 元素 | $0$ | $1$ | $2$ | $3$ |
|---|---|---|---|---|
| order | $1$ | ____ | ____ | ____ |

### 答案
1. 6
2. 3
3. 2

## 7. 設 $H$ 是 $G$ 的 subgroup，$a, b \in G$。下列哪些和 $aH = bH$ 等價？
- [x] $a^{-1}b \in H$
- [ ] $ab \in H$
- [x] $b \in aH$
- [x] $aH \cap bH \neq \varnothing$

## 8. 用 Lagrange's theorem 說明為什麼 order 是 prime 的 group 一定是 cyclic group。

可以使用下面的式子：

$$
|G| = [G : H] \cdot |H|
$$

### 答案
Let $|G| = p$ be prime and take $a \in G$ with $a \neq e$. By Lagrange's theorem, $|\langle a \rangle|$ divides $p$. Since it is greater than $1$, it equals $p$, so $G = \langle a \rangle$.
