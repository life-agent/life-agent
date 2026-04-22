"""
Fibonacci number calculator with multiple implementations.
Fibonacci sequence: 0, 1, 1, 2, 3, 5, 8, 13, 21, 34, ...
"""

def fibonacci_recursive(n):
    """
    Calculate Fibonacci number using simple recursion.
    Time Complexity: O(2^n) - very slow for large n
    Space Complexity: O(n) - call stack
    """
    if n < 0:
        raise ValueError("n must be non-negative")
    if n <= 1:
        return n
    return fibonacci_recursive(n - 1) + fibonacci_recursive(n - 2)


def fibonacci_memoized(n, memo=None):
    """
    Calculate Fibonacci number using memoization.
    Time Complexity: O(n)
    Space Complexity: O(n)
    """
    if n < 0:
        raise ValueError("n must be non-negative")
    if memo is None:
        memo = {}
    if n in memo:
        return memo[n]
    if n <= 1:
        return n
    memo[n] = fibonacci_memoized(n - 1, memo) + fibonacci_memoized(n - 2, memo)
    return memo[n]


def fibonacci_iterative(n):
    """
    Calculate Fibonacci number using iteration (bottom-up).
    Time Complexity: O(n)
    Space Complexity: O(1) - most efficient
    """
    if n < 0:
        raise ValueError("n must be non-negative")
    if n <= 1:
        return n
    
    a, b = 0, 1
    for _ in range(2, n + 1):
        a, b = b, a + b
    return b


def fibonacci_generator():
    """
    Generator that yields Fibonacci numbers indefinitely.
    Useful for getting sequence without calculating from scratch each time.
    """
    a, b = 0, 1
    while True:
        yield a
        a, b = b, a + b


def get_fibonacci_sequence(count):
    """
    Get the first 'count' Fibonacci numbers as a list.
    """
    if count < 0:
        raise ValueError("count must be non-negative")
    
    fib_gen = fibonacci_generator()
    return [next(fib_gen) for _ in range(count)]


# Example usage and testing
if __name__ == "__main__":
    print("Fibonacci Calculator Examples")
    print("=" * 40)
    
    # Test the iterative function (recommended for most use cases)
    print("\nFirst 15 Fibonacci numbers (iterative):")
    for i in range(15):
        print(f"F({i}) = {fibonacci_iterative(i)}")
    
    print("\n" + "=" * 40)
    print("\nComparison of methods for F(30):")
    
    import time
    
    # Test iterative
    start = time.time()
    result_iter = fibonacci_iterative(30)
    time_iter = time.time() - start
    print(f"Iterative:  F(30) = {result_iter} (took {time_iter:.6f}s)")
    
    # Test memoized
    start = time.time()
    result_memo = fibonacci_memoized(30)
    time_memo = time.time() - start
    print(f"Memoized:   F(30) = {result_memo} (took {time_memo:.6f}s)")
    
    # Test recursive (may be slow for large n)
    print("\nNote: Recursive method is intentionally skipped for n=30 due to O(2^n) complexity")
    print("For comparison, F(10) recursive:")
    start = time.time()
    result_rec = fibonacci_recursive(10)
    time_rec = time.time() - start
    print(f"Recursive:  F(10) = {result_rec} (took {time_rec:.6f}s)")
    
    # Using generator
    print("\n" + "=" * 40)
    print("First 20 numbers using generator:")
    sequence = get_fibonacci_sequence(20)
    print(sequence)
