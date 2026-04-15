import React, { useState } from 'react';

/**
 * 计数器组件
 * 一个简单的计数器，支持增加、减少和重置功能
 */
interface CounterProps {
  initialValue?: number;
  step?: number;
  min?: number;
  max?: number;
}

const Counter: React.FC<CounterProps> = ({
  initialValue = 0,
  step = 1,
  min = Number.MIN_SAFE_INTEGER,
  max = Number.MAX_SAFE_INTEGER,
}) => {
  const [count, setCount] = useState<number>(initialValue);

  const increment = () => {
    if (count + step <= max) {
      setCount(count + step);
    }
  };

  const decrement = () => {
    if (count - step >= min) {
      setCount(count - step);
    }
  };

  const reset = () => {
    setCount(initialValue);
  };

  return (
    <div className="counter-container" style={styles.container}>
      <h2 style={styles.title}>计数器</h2>
      <div style={styles.display}>
        <span style={styles.count}>{count}</span>
      </div>
      <div style={styles.buttons}>
        <button
          onClick={decrement}
          disabled={count - step < min}
          style={styles.button}
        >
          -{step}
        </button>
        <button onClick={reset} style={styles.resetButton}>
          重置
        </button>
        <button
          onClick={increment}
          disabled={count + step > max}
          style={styles.button}
        >
          +{step}
        </button>
      </div>
      <p style={styles.info}>
        当前值: {count} | 步长: {step}
      </p>
    </div>
  );
};

// 内联样式
const styles: { [key: string]: React.CSSProperties } = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '20px',
    border: '2px solid #ddd',
    borderRadius: '8px',
    maxWidth: '300px',
    margin: '20px auto',
    backgroundColor: '#f9f9f9',
  },
  title: {
    marginBottom: '15px',
    color: '#333',
  },
  display: {
    fontSize: '48px',
    fontWeight: 'bold',
    marginBottom: '20px',
    padding: '10px 30px',
    backgroundColor: '#fff',
    border: '1px solid #ccc',
    borderRadius: '4px',
  },
  count: {
    color: '#007bff',
  },
  buttons: {
    display: 'flex',
    gap: '10px',
    marginBottom: '15px',
  },
  button: {
    padding: '10px 20px',
    fontSize: '18px',
    cursor: 'pointer',
    border: 'none',
    borderRadius: '4px',
    backgroundColor: '#007bff',
    color: 'white',
    transition: 'background-color 0.2s',
  },
  resetButton: {
    padding: '10px 20px',
    fontSize: '16px',
    cursor: 'pointer',
    border: 'none',
    borderRadius: '4px',
    backgroundColor: '#6c757d',
    color: 'white',
    transition: 'background-color 0.2s',
  },
  info: {
    fontSize: '14px',
    color: '#666',
  },
};

export default Counter;
