import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import Counter from './Counter';

describe('Counter Component', () => {
  // 测试默认渲染
  test('renders with default initial value of 0', () => {
    render(<Counter />);
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  // 测试自定义初始值
  test('renders with custom initial value', () => {
    render(<Counter initialValue={10} />);
    expect(screen.getByText('10')).toBeInTheDocument();
  });

  // 测试增加功能
  test('increments count when + button is clicked', () => {
    render(<Counter />);
    const incrementButton = screen.getByText('+1');
    fireEvent.click(incrementButton);
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  // 测试减少功能
  test('decrements count when - button is clicked', () => {
    render(<Counter initialValue={5} />);
    const decrementButton = screen.getByText('-1');
    fireEvent.click(decrementButton);
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  // 测试重置功能
  test('resets count to initial value when reset button is clicked', () => {
    render(<Counter initialValue={10} />);
    const incrementButton = screen.getByText('+1');
    const resetButton = screen.getByText('重置');
    
    fireEvent.click(incrementButton);
    fireEvent.click(incrementButton);
    expect(screen.getByText('12')).toBeInTheDocument();
    
    fireEvent.click(resetButton);
    expect(screen.getByText('10')).toBeInTheDocument();
  });

  // 测试自定义步长
  test('uses custom step value', () => {
    render(<Counter step={5} />);
    const incrementButton = screen.getByText('+5');
    fireEvent.click(incrementButton);
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  // 测试最小值限制
  test('does not go below min value', () => {
    render(<Counter initialValue={5} min={0} />);
    const decrementButton = screen.getByText('-1');
    
    // 点击5次，应该停留在0
    for (let i = 0; i < 10; i++) {
      fireEvent.click(decrementButton);
    }
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  // 测试最大值限制
  test('does not go above max value', () => {
    render(<Counter initialValue={95} max={100} />);
    const incrementButton = screen.getByText('+1');
    
    // 点击10次，应该停留在100
    for (let i = 0; i < 10; i++) {
      fireEvent.click(incrementButton);
    }
    expect(screen.getByText('100')).toBeInTheDocument();
  });
});
